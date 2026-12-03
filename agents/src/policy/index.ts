// AGT-03 Policy. The model matches the DISP rule, proposes the outcome and D&I band and writes the rationale. Code (never the
// model) calculates redress, interest, required authority and policy confidence, so the model cannot change an amount.
import {
  calculateRedress,
  confidenceFromDecimalString,
  formatPence,
  parsePence,
  policyConfidence,
  requiredAuthority,
  selectCapPrecedent,
  type Authority,
  type DiBand,
  type DispRule,
  type IssueCategory,
  type Outcome,
} from '@clearview/shared';
import { AGENT_BUDGET_MS, asArray, asRecord, ensureCitations, loadPrompt, str, type AgentDeps } from '../common.ts';
import { policyModelSchema } from '../schemas.ts';
import type { LossCandidate } from '../evidence/index.ts';

export const POLICY_PROMPT_VERSION = 'policy.v2';

/** Thrown when MCP-T02 cannot be reached: a precedent cannot be confirmed, so the case goes to a human (AGENT_FAILURE). */
export class PrecedentIndexUnavailableError extends Error {
  constructor() {
    super('precedent index unavailable');
    this.name = 'PrecedentIndexUnavailableError';
  }
}

export interface PolicyInput {
  complaint_id: string;
  issue_category: IssueCategory;
  intent_summary: string;
  loss_candidates: readonly LossCandidate[];
  deprived_of_funds: boolean;
  deprivation_days: number;
  legal_threat: boolean;
  /** True when any vulnerability marker has been applied (Triage or CRM). */
  vulnerable: boolean;
}

export interface PrecedentMatch {
  precedent_id: string;
  /** combined_score in ten-thousandths. */
  similarity: number;
  synthetic: boolean;
  outcome: string;
}

export interface PolicyResult {
  disp_rule: DispRule;
  outcome: Outcome;
  outcome_rationale: string;
  precedent_matches: PrecedentMatch[];
  di_band: DiBand;
  direct_loss: string;
  di_amount: string;
  interest_amount: string;
  total_redress: string;
  total_redress_pence: bigint;
  deprivation_days: number;
  required_authority: Authority;
  /** Integer ten-thousandths. */
  rule_match_score: number;
  policy_confidence: number;
  index_version: string;
  model_id: string;
}

export const policyModelInput = (i: PolicyInput) => ({
  complaint_id: i.complaint_id,
  issue_category: i.issue_category,
  intent_summary: i.intent_summary,
  loss_candidates: i.loss_candidates.map((c) => ({ evidence_id: c.evidence_id, reference: c.reference, amount: c.amount })),
  deprivation_days: i.deprivation_days,
});

const toTenThousandths = (v: unknown): number => Math.round(Number(v) * 10000);

export const runPolicy = async (deps: AgentDeps, i: PolicyInput, timeoutMs: number = AGENT_BUDGET_MS['AGT-03']): Promise<PolicyResult> => {
  const hybrid = await deps.tools.call('T02', 'hybrid_query', {
    query_text: i.intent_summary,
    collections: ['PRECEDENTS', 'DISP_RULES'],
    filters: { issue_category: i.issue_category },
    top_k: 5,
    min_similarity: 0.5,
    caller_id: 'AGT-03',
    complaint_id: i.complaint_id,
  });
  if (hybrid.status === 'UNAVAILABLE' || hybrid.status === 'DENIED' || hybrid.status === 'INVALID_REQUEST') throw new PrecedentIndexUnavailableError();

  const hits = asArray(hybrid.hits).map(asRecord);
  const precedents: PrecedentMatch[] = hits
    .filter((h) => str(h.collection) === 'PRECEDENTS')
    .map((h) => ({
      precedent_id: str(h.doc_id),
      similarity: toTenThousandths(h.combined_score),
      synthetic: h.synthetic === true,
      outcome: str(asRecord(h.attributes).outcome),
    }));

  const version = deps.prompt_set === 'v3' ? 'policy.v3' : POLICY_PROMPT_VERSION;
  // v3 also shows each precedent's own D&I band (knowledge-base data, never its pound totals); v2 wording is unchanged for replay.
  const bandOf = new Map(
    hits.filter((h) => str(h.collection) === 'PRECEDENTS').map((h) => [str(h.doc_id), str(asRecord(h.attributes).di_band)] as const),
  );
  const context = precedents
    .map((p) => {
      const band = deps.prompt_set === 'v3' ? bandOf.get(p.precedent_id) : undefined;
      const bandText = band ? `, D&I band ${band}` : '';
      return `${p.precedent_id} (outcome ${p.outcome}${bandText}, similarity ${(p.similarity / 10000).toFixed(4)})`;
    })
    .join('; ');
  const system_prompt = `${loadPrompt(`${version}.md`)}\n\nRetrieved precedents (synthetic): ${context || 'none above the similarity floor'}`;

  const out = await deps.model.complete({
    agent_id: 'AGT-03',
    prompt_version: version,
    input: policyModelInput(i),
    schema: policyModelSchema,
    system_prompt,
    model_id: deps.models.strong,
    timeout_ms: timeoutMs,
  });
  const m = out.output;

  // Redress is arithmetic on verified losses only. A not-upheld outcome carries no loss and no D&I.
  const upheld = m.outcome !== 'NOT_UPHELD';
  const di_band: DiBand = upheld ? m.di_band : 'NONE';
  const redress = calculateRedress({
    loss_items: upheld ? i.loss_candidates.map((c) => ({ amount_pence: parsePence(c.amount), reference: c.reference })) : [],
    di_band,
    deprivation_days: upheld && i.deprived_of_funds ? i.deprivation_days : 0,
  });

  const rule_match_score = confidenceFromDecimalString(m.rule_match_score);
  const policy_confidence = policyConfidence({
    rule_match_score,
    best_precedent: selectCapPrecedent(precedents, m.outcome),
  });

  return {
    disp_rule: m.disp_rule,
    outcome: m.outcome,
    outcome_rationale: ensureCitations(m.outcome_rationale, i.loss_candidates.map((c) => c.evidence_id)),
    precedent_matches: precedents,
    di_band,
    direct_loss: formatPence(redress.direct_loss_pence),
    di_amount: formatPence(redress.di_pence),
    interest_amount: formatPence(redress.interest_pence),
    total_redress: formatPence(redress.total_pence),
    total_redress_pence: redress.total_pence,
    deprivation_days: upheld && i.deprived_of_funds ? i.deprivation_days : 0,
    required_authority: requiredAuthority({ total_pence: redress.total_pence, legal_threat: i.legal_threat, vulnerable: i.vulnerable }),
    rule_match_score,
    policy_confidence,
    index_version: str(hybrid.index_version),
    model_id: out.model_id,
  };
};
