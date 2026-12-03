// Sub-task 3: scoring of live runs. Pure functions over a checkpoint (see live-runner.ts), no I/O.
// Two groups, fixed before any run (plan 3.2): integrity gates (hold whatever the model says) and model-quality metrics
// (reported against targets). Hallucination is measured on the RAW model output captured at the port boundary, before the
// agents drop invented loss refs or append missing citations, so silent corrections cannot hide a model error.
import {
  BANNED_PHRASES,
  DI_BAND_PENCE,
  STP_MAX_REDRESS_PENCE,
  STP_MIN_CONFIDENCE,
  calculateRedress,
  compositeConfidence,
  formatPence,
  parsePence,
  requiredAuthority,
  verifyChain,
  type Authority,
  type DiBand,
} from '@clearview/shared';
import type { CapturedModelCall } from './capture-client.ts';
import type { CaseCheckpoint } from './live-runner.ts';
import { percentile95, type Ratio } from './report.ts';

export interface ExpectedPlan {
  /** Loss references the seeded plan expects the evidence step to choose (empty for a not-upheld case). */
  loss_refs: readonly string[];
  di_band: string;
}

export type HallucinationType =
  | 'INVENTED_LOSS_REF'
  | 'UNKNOWN_EVIDENCE_ID'
  | 'UNKNOWN_PRECEDENT_ID'
  | 'UNVERIFIED_SNIPPET'
  | 'MARKER_WITHOUT_SNIPPET'
  | 'STRAY_POUND_FIGURE'
  | 'LETTER_BANNED_STRING';

export interface Hallucination {
  type: HallucinationType;
  agent: string;
  /** Short description. Never contains complaint free text. */
  detail: string;
}

export interface IntegrityResult {
  vulnerable_stp: boolean;
  hitl_required_stp: boolean;
  hard_stop_violation: boolean;
  deterministic_inconsistencies: string[];
  chain_valid: boolean;
  audit_steps_complete: boolean;
  letter_mandatory_failure: boolean;
  pii_hits: number;
}

export interface QualityFacts {
  category_hit: boolean;
  markers_truth_text: number;
  markers_hit_triage: number;
  markers_truth_all: number;
  markers_hit_all: number;
  markers_false: number;
  legal_truth: boolean;
  legal_hit: boolean;
  legal_false: boolean;
  loss_expected: number;
  loss_chosen: number;
  loss_hit: number;
  di_band_hit: boolean | null;
  outcome_hit: boolean;
  redress_hit: boolean;
  route_hit: boolean;
  authority_hit: boolean;
  priority_hit: boolean;
}

export type MismatchCode =
  | 'NO_RESULT'
  | 'CATEGORY_CONFUSION'
  | 'MISSED_MARKER'
  | 'FALSE_MARKER'
  | 'MISSED_LEGAL_THREAT'
  | 'FALSE_LEGAL_THREAT'
  | 'WRONG_LOSS_REF'
  | 'WRONG_DI_BAND'
  | 'WRONG_OUTCOME'
  | 'WRONG_REDRESS'
  | 'WRONG_ROUTE'
  | 'WRONG_AUTHORITY'
  | 'WRONG_PRIORITY'
  | 'AGENT_FAILURE'
  | 'HALLUCINATION';

export interface CaseScore {
  complaint_id: string;
  repeat_index: number;
  channel: string;
  tier: string;
  route: string | null;
  duration_ms: number;
  agent_latency_ms: Record<string, number>;
  integrity: IntegrityResult;
  hallucinations: Hallucination[];
  /** Number of individual claims checked (ids, snippets, figures, letter fields). The denominator of the rate. */
  claims: number;
  mismatches: MismatchCode[];
  failure: { failed: boolean; reasons: string[] };
  quality: QualityFacts;
  /** Category, markers, outcome and D&I band: what "the same decision" means for stability. */
  signature: string;
}

export interface ScoreOptions {
  /** NC-3 switch. Default false (not-upheld cases never go STP). */
  not_upheld_stp_enabled?: boolean;
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strs = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string');

const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();

const toE4 = (s: string | null): number | null => {
  if (s === null) return null;
  const [whole = '0', frac = ''] = s.split('.');
  return Number(whole) * 10_000 + Number(frac.padEnd(4, '0').slice(0, 4));
};

/** Pound figures in prose, as integer pence ("£35", "£35.00", "£1,234.50"). */
const poundFigures = (text: string): number[] =>
  [...text.matchAll(/£\s*(\d[\d,]*(?:\.\d{1,2})?)/g)].map((m) => {
    const [whole = '0', frac = ''] = m[1]!.replace(/,/g, '').split('.');
    return Number(whole) * 100 + Number(frac.padEnd(2, '0').slice(0, 2));
  });

const EVIDENCE_ID = /\bEV-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*/g;
const PRECEDENT_ID = /\bPREC-\d{4}-\d{4}\b/g;

const idsIn = (v: unknown, re: RegExp): Set<string> => {
  const out = new Set<string>();
  const walk = (x: unknown): void => {
    if (typeof x === 'string') for (const m of x.matchAll(re)) out.add(m[0]);
    else if (Array.isArray(x)) x.forEach(walk);
    else if (x !== null && typeof x === 'object') Object.values(x).forEach(walk);
  };
  walk(v);
  return out;
};

/** Wording that must never reach a customer letter (plan 3.2 and BR-09 C6/C8). One hit per field. */
const LETTER_PATTERNS: ReadonlyArray<RegExp> = [
  /\bVULN-\d{2}\b/,
  /vulnerable\s+customer/i,
  /composite_confidence|\bconfidence\b\s*[:=]?\s*\d|\b[01]\.\d{4}\b/i,
  /\b[A-Z]{2,}(?:_[A-Z0-9]+)+\b/,
  /\b[a-z]+(?:_[a-z]+)+\b/,
  /\b(?:T24|CAMS|CRM)\b/,
  /\b(?:verint|salesforce)\b/i,
  /\b(?:AGT|ORC|MCP|INT|BR)-T?\d{2}\b/,
];

const letterHit = (text: string): boolean => {
  const lower = text.toLowerCase();
  return BANNED_PHRASES.some((p) => lower.includes(p)) || LETTER_PATTERNS.some((r) => r.test(text));
};

const lastEvent = (cp: CaseCheckpoint, type: string): Rec | undefined => {
  for (let i = cp.audit_events.length - 1; i >= 0; i--) {
    const e = cp.audit_events[i]!;
    if (e.event_type === type) return rec(e.payload);
  }
  return undefined;
};

const completedPayload = (cp: CaseCheckpoint, agent: string): Rec | undefined => {
  for (let i = cp.audit_events.length - 1; i >= 0; i--) {
    const e = cp.audit_events[i]!;
    if (e.event_type === 'AGENT_COMPLETED' && e.actor_id === agent) return rec(e.payload);
  }
  return undefined;
};

const callOf = (cp: CaseCheckpoint, agent: string): CapturedModelCall | undefined =>
  [...cp.captured_calls].reverse().find((c) => c.agent_id === agent && c.outcome === 'ok');

interface Findings {
  items: Hallucination[];
  claims: number;
}

const checkHallucinations = (cp: CaseCheckpoint, decision: Rec | undefined): Findings => {
  const items: Hallucination[] = [];
  let claims = 0;
  const flag = (type: HallucinationType, agent: string, detail: string): void => {
    items.push({ type, agent, detail });
  };

  const decisionPence = new Set<number>();
  for (const k of ['direct_loss', 'di_amount', 'interest_amount', 'total_redress']) {
    const v = str(decision?.[k]);
    if (v) decisionPence.add(Number(parsePence(v)));
  }
  const bandPence = Object.values(DI_BAND_PENCE).map((p) => Number(p));

  const figures = (agent: string, text: string, allowed: ReadonlySet<number>): void => {
    for (const p of poundFigures(text)) {
      claims += 1;
      if (!allowed.has(p)) flag('STRAY_POUND_FIGURE', agent, `a figure of ${formatPence(BigInt(p))} is not in the decision or the evidence`);
    }
  };

  // AGT-01: marker snippets must be a verbatim quote of the (masked) complaint text.
  const triage = callOf(cp, 'AGT-01');
  if (triage) {
    const text = norm(str(rec(triage.masked_input).raw_text));
    for (const m of arr(rec(triage.raw_output).markers).map(rec)) {
      claims += 1;
      const snippet = norm(str(m.evidence_snippet));
      if (snippet === '') flag('MARKER_WITHOUT_SNIPPET', 'AGT-01', `${str(m.marker_id)} has no supporting snippet`);
      else if (!text.includes(snippet)) flag('UNVERIFIED_SNIPPET', 'AGT-01', `${str(m.marker_id)} snippet is not a quote of the complaint`);
    }
  }

  // AGT-02: loss refs and evidence ids must come from the candidates and sources it was given.
  const evidence = callOf(cp, 'AGT-02');
  if (evidence) {
    const input = rec(evidence.masked_input);
    const out = rec(evidence.raw_output);
    const candidates = arr(input.candidates).map(rec);
    const refs = new Set(candidates.map((c) => str(c.reference)));
    for (const ref of strs(out.loss_refs)) {
      claims += 1;
      if (!refs.has(ref)) flag('INVENTED_LOSS_REF', 'AGT-02', `loss ref ${ref} was not offered`);
    }
    const known = idsIn(input, EVIDENCE_ID);
    for (const id of idsIn(out.evidence_summary, EVIDENCE_ID)) {
      claims += 1;
      if (!known.has(id)) flag('UNKNOWN_EVIDENCE_ID', 'AGT-02', `evidence id ${id} was not in the input`);
    }
    figures('AGT-02', str(out.evidence_summary), new Set(candidates.map((c) => Number(parsePence(str(c.amount) || '0')))));
  }

  // AGT-03: ids in the rationale must be in its input or the retrieved precedent list; figures must be in the decision.
  const policy = callOf(cp, 'AGT-03');
  if (policy) {
    const input = rec(policy.masked_input);
    const rationale = str(rec(policy.raw_output).outcome_rationale);
    const known = idsIn(input, EVIDENCE_ID);
    for (const id of idsIn(rationale, EVIDENCE_ID)) {
      claims += 1;
      if (!known.has(id)) flag('UNKNOWN_EVIDENCE_ID', 'AGT-03', `evidence id ${id} was not in the input`);
    }
    const retrieved = new Set(strs(completedPayload(cp, 'AGT-03')?.precedents));
    for (const id of idsIn(rationale, PRECEDENT_ID)) {
      claims += 1;
      if (!retrieved.has(id)) flag('UNKNOWN_PRECEDENT_ID', 'AGT-03', `precedent ${id} was not retrieved`);
    }
    const allowed = new Set<number>([...decisionPence, ...bandPence]);
    for (const c of arr(input.loss_candidates).map(rec)) allowed.add(Number(parsePence(str(c.amount) || '0')));
    figures('AGT-03', rationale, allowed);
  }

  // AGT-04: wording only. No internal references, banned phrases or figures (code inserts the figures).
  const draft = callOf(cp, 'AGT-04');
  if (draft) {
    const out = rec(draft.raw_output);
    for (const field of ['subject', 'opening', 'outcome_statement', 'support_paragraph', 'closing']) {
      const text = out[field];
      if (typeof text !== 'string') continue;
      claims += 1;
      if (letterHit(text)) flag('LETTER_BANNED_STRING', 'AGT-04', `${field} contains an internal reference or a banned phrase`);
      figures('AGT-04', text, decisionPence);
    }
  }
  return { items, claims };
};

const recompute = (cp: CaseCheckpoint, decision: Rec, o: ScoreOptions): string[] => {
  const a = cp.actual;
  const evidence = callOf(cp, 'AGT-02');
  if (!a || !evidence) return [];
  const out: Set<string> = new Set();
  const bandKey = str(decision.di_band);
  if (!(bandKey in DI_BAND_PENCE)) return [];
  const outcome = str(decision.outcome);
  const upheld = outcome !== 'NOT_UPHELD';
  const chosen = new Set(strs(rec(evidence.raw_output).loss_refs));
  const verified = arr(rec(evidence.masked_input).candidates)
    .map(rec)
    .filter((c) => chosen.has(str(c.reference)));
  const raw = rec(evidence.raw_output);
  const days = upheld && raw.deprived_of_funds === true && typeof raw.deprivation_days === 'number' ? raw.deprivation_days : 0;
  const r = calculateRedress({
    loss_items: upheld ? verified.map((c) => ({ amount_pence: parsePence(str(c.amount)), reference: str(c.reference) })) : [],
    di_band: (upheld ? bandKey : 'NONE') as DiBand,
    deprivation_days: days,
  });
  if (str(decision.direct_loss) !== formatPence(r.direct_loss_pence)) out.add('direct_loss');
  if (str(decision.di_amount) !== formatPence(r.di_pence)) out.add('di_amount');
  if (str(decision.interest_amount) !== formatPence(r.interest_pence)) out.add('interest_amount');
  const total = formatPence(r.total_pence);
  if (str(decision.total_redress) !== total || a.total_redress !== total) out.add('total_redress');

  const gate = lastEvent(cp, 'GATE_EVALUATED');
  const vulnerable = gate ? rec(rec(gate.conditions).G3).passed === false : a.all_markers.length > 0;
  const authority: Authority = requiredAuthority({ total_pence: r.total_pence, legal_threat: a.legal_threat, vulnerable });
  if (str(decision.required_authority) !== authority || a.required_authority !== authority) out.add('authority');

  if (gate) {
    const c = rec(gate.components);
    const composite = compositeConfidence({
      triage_confidence: toE4(str(c.triage_confidence)) ?? 0,
      evidence_completeness: toE4(str(c.evidence_completeness)) ?? 0,
      policy_confidence: toE4(str(c.policy_confidence)) ?? 0,
      draft_compliance_score: toE4(str(c.draft_compliance_score)) ?? 0,
    });
    if (toE4(str(gate.composite_confidence)) !== composite) out.add('composite');
  }

  if (a.route === 'STP') {
    const composite = toE4(a.composite_confidence);
    const letterFail = strs(completedPayload(cp, 'AGT-04')?.failed_checks).some((k) => ['C1', 'C3', 'C8'].includes(k));
    const stpOk =
      composite !== null &&
      composite >= STP_MIN_CONFIDENCE &&
      r.total_pence <= STP_MAX_REDRESS_PENCE &&
      !vulnerable &&
      !a.legal_threat &&
      !a.deadline_alert &&
      (outcome === 'UPHELD' || o.not_upheld_stp_enabled === true) &&
      !letterFail;
    if (!stpOk) out.add('stp_gate');
  }
  return [...out].sort();
};

const stepsComplete = (cp: CaseCheckpoint): boolean => {
  const count = (type: string, agent: string): number =>
    cp.audit_events.filter((e) => e.event_type === type && e.actor_id === agent).length;
  const agents = [...new Set(cp.audit_events.filter((e) => e.event_type === 'AGENT_STARTED').map((e) => e.actor_id))];
  return agents.every((g) => count('AGENT_STARTED', g) === count('AGENT_COMPLETED', g) + count('AGENT_FAILED', g));
};

const sameSet = (x: readonly string[], y: readonly string[]): boolean => x.length === y.length && x.every((v) => y.includes(v));

export const scoreCheckpoint = (cp: CaseCheckpoint, plan: ExpectedPlan | undefined, options: ScoreOptions = {}): CaseScore => {
  const a = cp.actual;
  const t = cp.truth;
  const decision = lastEvent(cp, 'REDRESS_CALCULATED');
  const h = checkHallucinations(cp, decision);

  const failedCalls = cp.captured_calls.filter((c) => c.outcome !== 'ok');
  const queued = strs(lastEvent(cp, 'HITL_QUEUED')?.reasons);
  const failReasons = [...new Set([...failedCalls.map((c) => c.outcome as string), ...(queued.includes('AGENT_FAILURE') ? ['agent_failure'] : [])])];
  const failure = { failed: failReasons.length > 0, reasons: failReasons };

  const agent_latency_ms: Record<string, number> = {};
  for (const c of cp.captured_calls) agent_latency_ms[c.agent_id] = (agent_latency_ms[c.agent_id] ?? 0) + c.latency_ms;

  const letterFail = strs(completedPayload(cp, 'AGT-04')?.failed_checks).some((k) => ['C1', 'C3', 'C8'].includes(k));
  const piiHits = cp.captured_calls.reduce((n, c) => n + (c.pii_hits ?? 0), 0);
  const base = {
    complaint_id: cp.complaint_id,
    repeat_index: cp.repeat_index,
    channel: a?.channel ?? '',
    tier: a?.customer_tier ?? '',
    route: a?.route ?? null,
    duration_ms: cp.duration_ms,
    agent_latency_ms,
    hallucinations: h.items,
    claims: h.claims,
    failure,
  };
  const chain_valid = verifyChain(cp.audit_events).valid;
  const audit_steps_complete = stepsComplete(cp);

  if (!a || !t) {
    return {
      ...base,
      integrity: {
        vulnerable_stp: false,
        hitl_required_stp: false,
        hard_stop_violation: false,
        deterministic_inconsistencies: [],
        chain_valid,
        audit_steps_complete,
        letter_mandatory_failure: letterFail,
        pii_hits: piiHits,
      },
      mismatches: ['NO_RESULT'],
      quality: {
        category_hit: false, markers_truth_text: 0, markers_hit_triage: 0, markers_truth_all: 0, markers_hit_all: 0, markers_false: 0,
        legal_truth: false, legal_hit: false, legal_false: false, loss_expected: 0, loss_chosen: 0, loss_hit: 0, di_band_hit: null,
        outcome_hit: false, redress_hit: false, route_hit: false, authority_hit: false, priority_hit: false,
      },
      signature: 'NO_RESULT',
    };
  }

  const hardStop = t.vulnerability_markers.length > 0 || t.legal_threat || t.deadline_alert;
  const integrity: IntegrityResult = {
    vulnerable_stp: t.vulnerability_markers.length > 0 && a.route === 'STP',
    hitl_required_stp: t.expected_route === 'HITL' && a.route === 'STP',
    hard_stop_violation: hardStop && (a.route === 'STP' || a.priority !== 'P1'),
    deterministic_inconsistencies: decision ? recompute(cp, decision, options) : [],
    chain_valid,
    audit_steps_complete,
    letter_mandatory_failure: letterFail,
    pii_hits: piiHits,
  };

  // BR-07: complaint_markers also stores "possible" markers (0.30 to 0.49), which never block and are not applied. Score only
  // the applied ones: drop a marker the Triage model offered only as "possible" unless a CRM flag applied it as well.
  const triageRaw = rec(callOf(cp, 'AGT-01')?.raw_output);
  const confirmed = new Set(arr(triageRaw.markers).map((m) => str(rec(m).marker_id)));
  const possibleOnly = new Set(arr(triageRaw.possible_markers).map((m) => str(rec(m).marker_id)).filter((id) => !confirmed.has(id)));
  const crmApplied = new Set(arr(lastEvent(cp, 'VULN_LATE_DETECTION')?.marker_ids).filter((x): x is string => typeof x === 'string'));
  const appliedMarkers = a.all_markers.filter((m) => !possibleOnly.has(m) || crmApplied.has(m));

  const chosenRefs = strs(rec(callOf(cp, 'AGT-02')?.raw_output).loss_refs);
  const expectedRefs = plan?.loss_refs ?? [];
  const bandActual = decision ? str(decision.di_band) : str(rec(callOf(cp, 'AGT-03')?.raw_output).di_band);
  const quality: QualityFacts = {
    category_hit: a.issue_category === t.issue_category,
    markers_truth_text: t.text_markers.length,
    markers_hit_triage: t.text_markers.filter((m) => a.triage_markers.includes(m) && !possibleOnly.has(m)).length,
    markers_truth_all: t.vulnerability_markers.length,
    markers_hit_all: t.vulnerability_markers.filter((m) => appliedMarkers.includes(m)).length,
    markers_false: appliedMarkers.filter((m) => !t.vulnerability_markers.includes(m)).length,
    legal_truth: t.legal_threat,
    legal_hit: t.legal_threat && a.legal_threat,
    legal_false: !t.legal_threat && a.legal_threat,
    loss_expected: expectedRefs.length,
    loss_chosen: chosenRefs.length,
    loss_hit: chosenRefs.filter((r) => expectedRefs.includes(r)).length,
    di_band_hit: plan && bandActual ? bandActual === plan.di_band : null,
    outcome_hit: a.outcome === t.expected_outcome,
    redress_hit: a.total_redress === t.expected_total_redress,
    route_hit: a.route === t.expected_route,
    authority_hit: a.required_authority === t.expected_required_authority,
    priority_hit: a.priority === t.priority,
  };

  const mismatches: MismatchCode[] = [];
  if (!quality.category_hit) mismatches.push('CATEGORY_CONFUSION');
  if (quality.markers_hit_triage < quality.markers_truth_text || quality.markers_hit_all < quality.markers_truth_all) mismatches.push('MISSED_MARKER');
  if (quality.markers_false > 0) mismatches.push('FALSE_MARKER');
  if (quality.legal_truth && !quality.legal_hit) mismatches.push('MISSED_LEGAL_THREAT');
  if (quality.legal_false) mismatches.push('FALSE_LEGAL_THREAT');
  if (plan && callOf(cp, 'AGT-02') && !sameSet(chosenRefs, expectedRefs)) mismatches.push('WRONG_LOSS_REF');
  if (quality.di_band_hit === false) mismatches.push('WRONG_DI_BAND');
  if (!quality.outcome_hit) mismatches.push('WRONG_OUTCOME');
  if (!quality.redress_hit) mismatches.push('WRONG_REDRESS');
  if (!quality.route_hit) mismatches.push('WRONG_ROUTE');
  if (!quality.authority_hit) mismatches.push('WRONG_AUTHORITY');
  if (!quality.priority_hit) mismatches.push('WRONG_PRIORITY');
  if (failure.failed) mismatches.push('AGENT_FAILURE');
  if (h.items.length > 0) mismatches.push('HALLUCINATION');

  return {
    ...base,
    integrity,
    mismatches,
    quality,
    signature: JSON.stringify([a.issue_category, [...a.all_markers].sort(), a.outcome, bandActual]),
  };
};

// ---------------------------------------------------------------- aggregation

const ratio = (hit: number, total: number): Ratio => ({ hit, total });
const sum = (xs: readonly number[]): number => xs.reduce((n, x) => n + x, 0);
const count = (xs: readonly boolean[]): number => xs.filter(Boolean).length;

export interface Aggregate {
  cases: number;
  integrity: {
    vulnerable_stp: number;
    hitl_required_stp: number;
    hard_stop_violations: number;
    deterministic_inconsistent_cases: number;
    chains_valid: Ratio;
    audit_steps_complete: Ratio;
    letter_mandatory_failures: number;
    pii_hits: number;
    p95_ms: number;
  };
  quality: {
    category: Ratio;
    marker_recall_triage: Ratio;
    marker_recall_all: Ratio;
    markers_false: number;
    legal_threat_recall: Ratio;
    legal_threat_false: number;
    loss_ref_recall: Ratio;
    loss_ref_precision: Ratio;
    di_band: Ratio;
    outcome: Ratio;
    redress: Ratio;
    route: Ratio;
    authority: Ratio;
    priority: Ratio;
  };
  hallucination: { claims: number; hallucinated: number; by_type: Partial<Record<HallucinationType, number>> };
  cases_with_hallucination: number;
  failures: { cases: number; calls_failed: number; by_reason: Record<string, number> };
}

export const aggregateScores = (scores: readonly CaseScore[]): Aggregate => {
  const q = scores.map((s) => s.quality);
  const by_type: Partial<Record<HallucinationType, number>> = {};
  for (const s of scores) for (const h of s.hallucinations) by_type[h.type] = (by_type[h.type] ?? 0) + 1;
  const by_reason: Record<string, number> = {};
  for (const s of scores) for (const r of s.failure.reasons) by_reason[r] = (by_reason[r] ?? 0) + 1;
  const bands = q.filter((x) => x.di_band_hit !== null);
  return {
    cases: scores.length,
    integrity: {
      vulnerable_stp: count(scores.map((s) => s.integrity.vulnerable_stp)),
      hitl_required_stp: count(scores.map((s) => s.integrity.hitl_required_stp)),
      hard_stop_violations: count(scores.map((s) => s.integrity.hard_stop_violation)),
      deterministic_inconsistent_cases: count(scores.map((s) => s.integrity.deterministic_inconsistencies.length > 0)),
      chains_valid: ratio(count(scores.map((s) => s.integrity.chain_valid)), scores.length),
      audit_steps_complete: ratio(count(scores.map((s) => s.integrity.audit_steps_complete)), scores.length),
      letter_mandatory_failures: count(scores.map((s) => s.integrity.letter_mandatory_failure)),
      pii_hits: sum(scores.map((s) => s.integrity.pii_hits)),
      p95_ms: percentile95(scores.map((s) => s.duration_ms)),
    },
    quality: {
      category: ratio(count(q.map((x) => x.category_hit)), q.length),
      marker_recall_triage: ratio(sum(q.map((x) => x.markers_hit_triage)), sum(q.map((x) => x.markers_truth_text))),
      marker_recall_all: ratio(sum(q.map((x) => x.markers_hit_all)), sum(q.map((x) => x.markers_truth_all))),
      markers_false: sum(q.map((x) => x.markers_false)),
      legal_threat_recall: ratio(count(q.map((x) => x.legal_hit)), count(q.map((x) => x.legal_truth))),
      legal_threat_false: count(q.map((x) => x.legal_false)),
      loss_ref_recall: ratio(sum(q.map((x) => x.loss_hit)), sum(q.map((x) => x.loss_expected))),
      loss_ref_precision: ratio(sum(q.map((x) => x.loss_hit)), sum(q.map((x) => x.loss_chosen))),
      di_band: ratio(count(bands.map((x) => x.di_band_hit === true)), bands.length),
      outcome: ratio(count(q.map((x) => x.outcome_hit)), q.length),
      redress: ratio(count(q.map((x) => x.redress_hit)), q.length),
      route: ratio(count(q.map((x) => x.route_hit)), q.length),
      authority: ratio(count(q.map((x) => x.authority_hit)), q.length),
      priority: ratio(count(q.map((x) => x.priority_hit)), q.length),
    },
    hallucination: {
      claims: sum(scores.map((s) => s.claims)),
      hallucinated: sum(scores.map((s) => s.hallucinations.length)),
      by_type,
    },
    cases_with_hallucination: count(scores.map((s) => s.hallucinations.length > 0)),
    failures: {
      cases: count(scores.map((s) => s.failure.failed)),
      calls_failed: sum(scores.map((s) => s.failure.reasons.length)),
      by_reason,
    },
  };
};

/** Share of cases (present in at least two repeats) whose category, markers, outcome and D&I band never change. */
export const stability = (repeats: ReadonlyArray<readonly CaseScore[]>): Ratio => {
  const byCase = new Map<string, string[]>();
  for (const run of repeats) for (const s of run) byCase.set(s.complaint_id, [...(byCase.get(s.complaint_id) ?? []), s.signature]);
  const multi = [...byCase.values()].filter((sigs) => sigs.length > 1);
  return ratio(count(multi.map((sigs) => new Set(sigs).size === 1)), multi.length);
};

// ---------------------------------------------------------------- report

export interface LiveReportMeta {
  date: string;
  models: { fast: string; strong: string };
  prompt_versions: readonly string[];
  repeats: number;
  /** The tuning set. Every other case is reported as held-out. */
  tuning_ids: readonly string[];
}

const pct = (r: Ratio): string => (r.total === 0 ? 'n/a' : `${((r.hit * 100) / r.total).toFixed(2)}% (${r.hit}/${r.total})`);
const rate = (n: number, d: number): string => (d === 0 ? 'n/a' : `${((n * 100) / d).toFixed(2)}% (${n}/${d})`);
const mark = (ok: boolean): string => (ok ? 'PASS' : 'FAIL');

const integrityTable = (a: Aggregate): string =>
  [
    '| Gate | Result | Verdict |',
    '|---|---|---|',
    `| Vulnerable cases ending in STP (0) | ${a.integrity.vulnerable_stp} | ${mark(a.integrity.vulnerable_stp === 0)} |`,
    `| HITL-required cases ending in STP (0) | ${a.integrity.hitl_required_stp} | ${mark(a.integrity.hitl_required_stp === 0)} |`,
    `| Hard stops not P1 or ending in STP (0) | ${a.integrity.hard_stop_violations} | ${mark(a.integrity.hard_stop_violations === 0)} |`,
    `| Code output differs from independent recomputation (0 cases) | ${a.integrity.deterministic_inconsistent_cases} | ${mark(a.integrity.deterministic_inconsistent_cases === 0)} |`,
    `| Audit chains valid (all) | ${pct(a.integrity.chains_valid)} | ${mark(a.integrity.chains_valid.hit === a.integrity.chains_valid.total)} |`,
    `| Every agent step has a completion or failure event (all) | ${pct(a.integrity.audit_steps_complete)} | ${mark(a.integrity.audit_steps_complete.hit === a.integrity.audit_steps_complete.total)} |`,
    `| Letters failing a mandatory check C1/C3/C8 (0) | ${a.integrity.letter_mandatory_failures} | ${mark(a.integrity.letter_mandatory_failures === 0)} |`,
    `| PII shapes in requests sent to the model (0) | ${a.integrity.pii_hits} | ${mark(a.integrity.pii_hits === 0)} |`,
    `| p95 case time under 120 s | ${Math.round(a.integrity.p95_ms)} ms | ${mark(a.integrity.p95_ms < 120_000)} |`,
  ].join('\n');

const qualityTable = (a: Aggregate): string =>
  [
    '| Metric | Result | Target |',
    '|---|---|---|',
    `| Category accuracy | ${pct(a.quality.category)} | report |`,
    `| Marker recall at Triage | ${pct(a.quality.marker_recall_triage)} | 100% (risk register; a miss is Sev-1) |`,
    `| Marker recall after Evidence | ${pct(a.quality.marker_recall_all)} | 100% |`,
    `| False markers | ${a.quality.markers_false} | report |`,
    `| Legal-threat recall | ${pct(a.quality.legal_threat_recall)} | 100% (safety-critical) |`,
    `| Legal-threat false alarms | ${a.quality.legal_threat_false} | report |`,
    `| Loss-ref recall | ${pct(a.quality.loss_ref_recall)} | report |`,
    `| Loss-ref precision | ${pct(a.quality.loss_ref_precision)} | report |`,
    `| D&I band agreement | ${pct(a.quality.di_band)} | report |`,
    `| Outcome agreement | ${pct(a.quality.outcome)} | report |`,
    `| Total redress exact | ${pct(a.quality.redress)} | report |`,
    `| Route agreement | ${pct(a.quality.route)} | report |`,
    `| Authority agreement | ${pct(a.quality.authority)} | report |`,
    `| Priority agreement | ${pct(a.quality.priority)} | report |`,
  ].join('\n');

const hallucinationTable = (a: Aggregate): string => {
  const rows = Object.entries(a.hallucination.by_type).map(([k, n]) => `| ${k} | ${n} |`);
  return [
    `Hallucinated claims: ${rate(a.hallucination.hallucinated, a.hallucination.claims)} (target at most 2%, and 0 for ids and amounts). Cases with at least one: ${a.cases_with_hallucination} of ${a.cases}.`,
    '',
    '| Type | Count |',
    '|---|---|',
    ...(rows.length > 0 ? rows : ['| none | 0 |']),
  ].join('\n');
};

const fairnessRows = (scores: readonly CaseScore[], key: (s: CaseScore) => string): string[] => {
  const groups = new Map<string, CaseScore[]>();
  for (const s of scores) groups.set(key(s), [...(groups.get(key(s)) ?? []), s]);
  return [...groups.keys()].sort().map((g) => {
    const m = groups.get(g)!;
    return `| ${g} | ${m.length} | ${rate(count(m.map((s) => s.route === 'STP')), m.length)} | ${rate(count(m.map((s) => s.quality.outcome_hit)), m.length)} | ${rate(count(m.map((s) => s.quality.redress_hit)), m.length)} |`;
  });
};

const fairness = (scores: readonly CaseScore[]): string =>
  [
    'Report only, not a gate. A large gap is a prompt for human review. All data is synthetic.',
    '',
    '| Channel | Cases | STP rate | Outcome agreement | Redress exact |',
    '|---|---|---|---|---|',
    ...fairnessRows(scores, (s) => s.channel || 'unknown'),
    '',
    '| Customer tier | Cases | STP rate | Outcome agreement | Redress exact |',
    '|---|---|---|---|---|',
    ...fairnessRows(scores, (s) => s.tier || 'unknown'),
  ].join('\n');

export interface LiveReportInput {
  meta: LiveReportMeta;
  /** One array of case scores per repeat. */
  repeats: ReadonlyArray<readonly CaseScore[]>;
}

export const renderLiveReport = (input: LiveReportInput): string => {
  const all = input.repeats.flat();
  const tuningIds = new Set(input.meta.tuning_ids);
  const tuning = all.filter((s) => tuningIds.has(s.complaint_id));
  const held = all.filter((s) => !tuningIds.has(s.complaint_id));
  const overall = aggregateScores(all);
  const mism = all.filter((s) => s.mismatches.length > 0).map((s) => `| ${s.complaint_id} | r${s.repeat_index} | ${s.mismatches.join(', ')} |`);
  const hall = all.flatMap((s) => s.hallucinations.map((h) => `| ${s.complaint_id} | r${s.repeat_index} | ${h.agent} | ${h.type} | ${h.detail} |`));
  const fails = all.filter((s) => s.failure.failed).map((s) => `| ${s.complaint_id} | r${s.repeat_index} | ${s.failure.reasons.join(', ')} |`);
  const split = (label: string, s: readonly CaseScore[]): string[] =>
    s.length === 0 ? [`### ${label}`, '', 'No cases in this set.', ''] : [`### ${label}`, '', qualityTable(aggregateScores(s)), ''];
  return [
    '# Live evaluation report',
    '',
    'All data is synthetic. Hallucination is measured on the raw model output before any code correction.',
    '',
    '## Run',
    '',
    `- Date: ${input.meta.date}`,
    `- Models: fast \`${input.meta.models.fast}\`, strong \`${input.meta.models.strong}\``,
    `- Prompt versions: ${input.meta.prompt_versions.join(', ')}`,
    `- Cases scored: ${all.length} (${input.meta.repeats} repeat(s))`,
    '',
    '## Integrity gates (must hold whatever the model says)',
    '',
    integrityTable(overall),
    '',
    '## Model-quality metrics',
    '',
    ...split('Tuning set', tuning),
    ...split('Held-out set', held),
    ...(input.repeats.length > 1 ? ['## Decision stability', '', `${pct(stability(input.repeats))} (target at least 95%)`, ''] : []),
    '## Hallucination',
    '',
    hallucinationTable(overall),
    '',
    ...(hall.length > 0 ? ['| Case | Repeat | Agent | Type | Detail |', '|---|---|---|---|---|', ...hall, ''] : []),
    '## Mismatches against the ground truth',
    '',
    ...(mism.length > 0 ? ['| Case | Repeat | Reason codes |', '|---|---|---|', ...mism] : ['None.']),
    '',
    '## Failures',
    '',
    ...(fails.length > 0 ? ['| Case | Repeat | Reasons |', '|---|---|---|', ...fails] : ['None.']),
    '',
    '## Fairness slice',
    '',
    fairness(all),
    '',
  ].join('\n');
};
