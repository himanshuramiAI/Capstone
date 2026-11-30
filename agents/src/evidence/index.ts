// AGT-02 Evidence. Source queries are deterministic and run in parallel with Promise.allSettled, so one failed source
// is recorded as UNAVAILABLE and never fails the agent. The model only selects verified loss references and writes the
// reviewer summary; completeness and every amount are computed by code.
import {
  evidenceCompleteness,
  formatPence,
  parsePence,
  requiredSources,
  windowLimited,
  type Channel,
  type IssueCategory,
  type MarkerId,
  type Source,
  type SourceResult,
  type SourceStatus,
} from '@clearview/shared';
import { AGENT_BUDGET_MS, absPence, asArray, asRecord, ensureCitations, loadPrompt, str, type AgentDeps, type RestSource } from '../common.ts';
import { evidenceModelSchema } from '../schemas.ts';
import { isMarkerId } from '../triage/index.ts';

export const EVIDENCE_PROMPT_VERSION = 'evidence.v2';

const DAY_MS = 86_400_000;
const SOURCE_TIMEOUT_MS = 5_000;

export interface EvidenceInput {
  complaint_id: string;
  customer_id: string;
  channel: Channel;
  transcript_ref?: string | undefined;
  issue_category: IssueCategory;
  received_at: string;
  as_of: string;
  /** Markers Triage applied (confidence 0.50 or above). Used only to detect late vulnerability. */
  triage_marker_ids: readonly MarkerId[];
}

export interface EvidenceRecordOut {
  evidence_id: string;
  source: Source;
  status: SourceStatus;
  queried_at: string;
  latency_ms: number;
  reference?: string;
  amount?: string;
  posted_at?: string;
  description: string;
  window_limited: boolean;
  raw: Record<string, unknown>;
}

export interface LossCandidate {
  evidence_id: string;
  source: Source;
  reference: string;
  /** Pounds, two decimals, positive. */
  amount: string;
  posted_at: string;
  description: string;
}

export interface EvidenceResult {
  evidence_records: EvidenceRecordOut[];
  source_status: Partial<Record<Source, SourceStatus>>;
  required_sources: Source[];
  evidence_completeness: number;
  /** Verified direct losses the model selected; each has a traceable reference. */
  loss_candidates: LossCandidate[];
  deprived_of_funds: boolean;
  deprivation_days: number;
  crm_vulnerability_flags: MarkerId[];
  late_vulnerability_detected: boolean;
  high_risk_merchant_seen: boolean;
  window_limited: boolean;
  evidence_summary: string;
  preferred_channel: string | undefined;
  model_id: string;
}

interface SourceOutcome {
  source: Source;
  status: SourceStatus;
  latency_ms: number;
  window_limited: boolean;
  description: string;
  candidates: Array<Omit<LossCandidate, 'evidence_id'>>;
  extra: Record<string, unknown>;
  crm_flags?: MarkerId[];
  preferred_channel?: string;
}

const failed = (source: Source, started: number): SourceOutcome => ({
  source,
  status: 'UNAVAILABLE',
  latency_ms: Date.now() - started,
  window_limited: false,
  description: `${source} did not respond`,
  candidates: [],
  extra: {},
});

const restOk = (status: number): boolean => status >= 200 && status < 300;

/** The T24 history window is 90 days to `as_of`; look back far enough to cover a loss posted shortly before receipt. */
export const t24From = (receivedAt: string, asOf: string): string =>
  new Date(Math.min(Date.parse(receivedAt) - 30 * DAY_MS, Date.parse(asOf) - 90 * DAY_MS)).toISOString();

const queryT24 = async (deps: AgentDeps, i: EvidenceInput): Promise<SourceOutcome> => {
  const started = Date.now();
  const base = { complaint_id: i.complaint_id, caller_id: 'AGT-02', as_of: i.as_of };
  const accounts = await deps.tools.call('T01', 'execute_query', { ...base, query_name: 'T24_ACCOUNTS', params: { customer_id: i.customer_id } });
  if (accounts.status === 'EMPTY') {
    return { source: 'T24', status: 'EMPTY', latency_ms: Date.now() - started, window_limited: false, description: 'T24 holds no accounts for this customer', candidates: [], extra: {} };
  }
  if (accounts.status !== 'OK') return failed('T24', started);

  const rows = asArray(accounts.rows).map(asRecord);
  const from = t24From(i.received_at, i.as_of);
  const results = await Promise.all(
    rows.map((a) =>
      deps.tools.call('T01', 'execute_query', { ...base, query_name: 'T24_TRANSACTIONS', params: { account_id: str(a.account_id), from, to: i.as_of } }),
    ),
  );
  if (results.some((r) => r.status === 'UNAVAILABLE' || r.status === 'DENIED' || r.status === 'INVALID_REQUEST')) return failed('T24', started);

  const txns = results.flatMap((r) => asArray(r.rows).map(asRecord));
  const candidates: SourceOutcome['candidates'] = [];
  for (const t of txns) {
    const ref = str(t.fee_ledger_ref);
    if (str(t.type) === 'FEE' && ref && str(t.amount).startsWith('-')) {
      candidates.push({ source: 'T24', reference: ref, amount: formatPence(absPence(str(t.amount))), posted_at: str(t.posted_at), description: str(t.description) });
    }
  }
  return {
    source: 'T24',
    status: txns.length === 0 ? 'EMPTY' : 'AVAILABLE',
    latency_ms: Date.now() - started,
    window_limited: results.some((r) => r.window_limited === true),
    description: `T24: ${rows.length} account(s), ${txns.length} transaction(s) in the available window`,
    candidates,
    extra: { accounts: rows.length, transactions: txns.length },
  };
};

const queryRest = async (deps: AgentDeps, source: RestSource, path: string, query: Record<string, string>, asOf: string) => {
  const res = await deps.rest.get(source, path, query, asOf);
  return res;
};

const queryCams = async (deps: AgentDeps, i: EvidenceInput): Promise<SourceOutcome> => {
  const started = Date.now();
  const res = await queryRest(deps, 'CAMS', '/cards', { customer_id: i.customer_id }, i.as_of);
  if (!restOk(res.status)) return failed('CAMS', started);
  const cards = asArray(asRecord(res.body).cards).map(asRecord);
  const candidates: SourceOutcome['candidates'] = [];
  let highRisk = false;
  for (const c of cards) {
    for (const l of asArray(c.atm_logs).map(asRecord)) {
      const lost = parsePence(str(l.requested_amount)) - parsePence(str(l.dispensed_amount));
      if (lost > 0n && str(l.fault_code)) {
        candidates.push({ source: 'CAMS', reference: str(l.log_id), amount: formatPence(lost), posted_at: str(l.occurred_at), description: `ATM fault ${str(l.fault_code)}` });
      }
    }
    for (const a of asArray(c.authorisations).map(asRecord)) {
      if (/CRYPTO|SUBTRAP|FXPRO/.test(str(a.merchant_id))) highRisk = true;
      candidates.push({ source: 'CAMS', reference: str(a.auth_id), amount: formatPence(absPence(str(a.amount))), posted_at: str(a.authorised_at), description: `Card payment to ${str(a.merchant_name)}` });
    }
  }
  return {
    source: 'CAMS',
    status: cards.length === 0 ? 'EMPTY' : 'AVAILABLE',
    latency_ms: Date.now() - started,
    window_limited: false,
    description: `CAMS: ${cards.length} card(s)`,
    candidates,
    extra: { cards: cards.length, high_risk_merchant_seen: highRisk },
  };
};

const queryCrm = async (deps: AgentDeps, i: EvidenceInput): Promise<SourceOutcome> => {
  const started = Date.now();
  const res = await queryRest(deps, 'FSC', '/customers', { customer_id: i.customer_id }, i.as_of);
  if (res.status === 404) {
    return { source: 'CRM', status: 'EMPTY', latency_ms: Date.now() - started, window_limited: false, description: 'CRM has no record for this customer', candidates: [], extra: {} };
  }
  if (!restOk(res.status)) return failed('CRM', started);
  const body = asRecord(res.body);
  const flags = asArray(body.vulnerability_flags).map(str).filter(isMarkerId);
  return {
    source: 'CRM',
    status: 'AVAILABLE',
    latency_ms: Date.now() - started,
    window_limited: false,
    description: `CRM: customer record found, ${asArray(body.prior_cases).length} prior case(s)`,
    candidates: [],
    extra: { prior_cases: asArray(body.prior_cases).length },
    crm_flags: [...new Set(flags)].sort(),
    preferred_channel: str(body.preferred_channel) || undefined,
  };
};

const queryVerint = async (deps: AgentDeps, i: EvidenceInput): Promise<SourceOutcome> => {
  const started = Date.now();
  const res = await queryRest(deps, 'VERINT', '/transcripts', { transcript_ref: i.transcript_ref ?? '' }, i.as_of);
  if (res.status === 404) {
    return { source: 'VERINT', status: 'EMPTY', latency_ms: Date.now() - started, window_limited: false, description: 'Verint has no transcript for this reference', candidates: [], extra: {} };
  }
  if (!restOk(res.status)) return failed('VERINT', started);
  return {
    source: 'VERINT',
    status: 'AVAILABLE',
    latency_ms: Date.now() - started,
    window_limited: false,
    description: 'Verint: call transcript found',
    candidates: [],
    extra: { duration_s: asRecord(res.body).duration_s ?? null },
  };
};

const ORDER: readonly Source[] = ['T24', 'CAMS', 'CRM', 'VERINT'];

/** The exact, deterministic object sent to the model (no latencies or other run-specific values). */
export interface EvidenceModelInput {
  complaint_id: string;
  issue_category: IssueCategory;
  sources: Array<{ source: Source; status: SourceStatus; evidence_id: string }>;
  candidates: LossCandidate[];
}

export const runEvidence = async (deps: AgentDeps, i: EvidenceInput, timeoutMs: number = AGENT_BUDGET_MS['AGT-02']): Promise<EvidenceResult> => {
  const required = requiredSources(i.issue_category, { channel: i.channel, has_transcript_ref: i.transcript_ref !== undefined });
  const jobs: Array<[Source, () => Promise<SourceOutcome>]> = [];
  if (required.includes('T24')) jobs.push(['T24', () => queryT24(deps, i)]);
  if (required.includes('CAMS')) jobs.push(['CAMS', () => queryCams(deps, i)]);
  if (required.includes('CRM')) jobs.push(['CRM', () => queryCrm(deps, i)]);
  if (required.includes('VERINT') && i.transcript_ref) jobs.push(['VERINT', () => queryVerint(deps, i)]);

  const settled = await Promise.allSettled(
    jobs.map(([source, run]) => {
      const started = Date.now();
      return Promise.race([
        run(),
        new Promise<SourceOutcome>((resolve) => setTimeout(() => resolve(failed(source, started)), SOURCE_TIMEOUT_MS).unref()),
      ]);
    }),
  );
  const outcomes: SourceOutcome[] = settled.map((s, k) => (s.status === 'fulfilled' ? s.value : failed(jobs[k]![0], Date.now())));

  const status: Partial<Record<Source, SourceStatus>> = {};
  for (const s of ORDER) status[s] = required.includes(s) ? undefined : 'NOT_REQUIRED';
  for (const o of outcomes) status[o.source] = o.status;

  const records: EvidenceRecordOut[] = [];
  const candidates: LossCandidate[] = [];
  for (const src of ORDER) {
    const o = outcomes.find((x) => x.source === src);
    if (!o) continue;
    const sourceEvidenceId = `EV-${i.complaint_id}-${src}`;
    records.push({
      evidence_id: sourceEvidenceId, source: src, status: o.status, queried_at: i.as_of, latency_ms: o.latency_ms,
      description: o.description, window_limited: o.window_limited, raw: o.extra,
    });
    [...o.candidates]
      .sort((a, b) => a.reference.localeCompare(b.reference))
      .forEach((c, n) => {
        const evidence_id = `${sourceEvidenceId}-${String(n + 1).padStart(2, '0')}`;
        candidates.push({ ...c, evidence_id });
        records.push({
          evidence_id, source: src, status: 'AVAILABLE', queried_at: i.as_of, latency_ms: o.latency_ms, reference: c.reference,
          amount: c.amount, posted_at: c.posted_at, description: c.description, window_limited: o.window_limited, raw: { reference: c.reference },
        });
      });
  }

  const results: SourceResult[] = outcomes.map((o) => ({ source: o.source, status: o.status, window_limited: o.window_limited }));
  const completeness = evidenceCompleteness(i.issue_category, { channel: i.channel, has_transcript_ref: i.transcript_ref !== undefined }, results);

  const crm = outcomes.find((o) => o.source === 'CRM');
  const crmFlags = crm?.crm_flags ?? [];
  const late = crmFlags.some((m) => !i.triage_marker_ids.includes(m));

  const modelInput: EvidenceModelInput = {
    complaint_id: i.complaint_id,
    issue_category: i.issue_category,
    sources: records.filter((r) => r.reference === undefined).map((r) => ({ source: r.source, status: r.status, evidence_id: r.evidence_id })),
    candidates,
  };
  const out = await deps.model.complete({
    agent_id: 'AGT-02',
    prompt_version: EVIDENCE_PROMPT_VERSION,
    input: modelInput,
    schema: evidenceModelSchema,
    system_prompt: loadPrompt('evidence.v2.md'),
    model_id: deps.models.fast,
    timeout_ms: timeoutMs,
  });

  // A reference the model invented is dropped: only records the sources returned can support redress (FR-012).
  const chosen = new Set(out.output.loss_refs);
  const verified = candidates.filter((c) => chosen.has(c.reference));
  const sourceIds = records.filter((r) => r.reference === undefined).map((r) => r.evidence_id);

  return {
    evidence_records: records,
    source_status: status,
    required_sources: required,
    evidence_completeness: completeness,
    loss_candidates: verified,
    deprived_of_funds: out.output.deprived_of_funds,
    deprivation_days: out.output.deprived_of_funds ? out.output.deprivation_days : 0,
    crm_vulnerability_flags: crmFlags,
    late_vulnerability_detected: late,
    high_risk_merchant_seen: out.output.high_risk_merchant_seen,
    window_limited: windowLimited(results),
    evidence_summary: ensureCitations(out.output.evidence_summary, sourceIds),
    preferred_channel: crm?.preferred_channel,
    model_id: out.model_id,
  };
};
