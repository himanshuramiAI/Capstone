// BR-08 evidence completeness and policy confidence, BR-04 composite. Integer ten-thousandths, half-up.
import type { Channel, IssueCategory, Source, SourceStatus } from './enums.ts';
import { CONFIDENCE_SCALE, roundHalfUpToConfidence } from './money.ts';

export interface SourceResult {
  source: Source;
  status: SourceStatus;
  window_limited: boolean;
}

export interface EvidenceContext {
  channel: Channel;
  has_transcript_ref: boolean;
}

const BY_CATEGORY: Readonly<Record<IssueCategory, readonly Source[]>> = {
  DUPLICATE_CHARGES_FEES: ['T24', 'CRM'],
  ATM_PAYMENT_FAILURE: ['CAMS', 'T24', 'CRM'],
  UNAUTHORISED_TRANSACTION: ['CAMS', 'T24', 'CRM'],
  MORTGAGE_LOAN_DISPUTE: ['T24', 'CRM'],
  ACCOUNT_CLOSURE_SWITCHING: ['T24', 'CRM'],
  DATA_PRIVACY: ['CRM'],
};

/** The CRM is always required (it carries vulnerability flags). Verint only for call-centre with a transcript. */
export const requiredSources = (category: IssueCategory | undefined, ctx: EvidenceContext): Source[] => {
  const base: Source[] = category ? [...BY_CATEGORY[category]] : ['CRM'];
  if (ctx.channel === 'CALL_CENTRE' && ctx.has_transcript_ref) base.push('VERINT');
  return base;
};

const STATUS_SCORE_X2: Readonly<Record<SourceStatus, bigint>> = {
  AVAILABLE: 2n,
  EMPTY: 1n,
  UNAVAILABLE: 0n,
  NOT_REQUIRED: 2n,
};

/** Mean over required sources (never empty: CRM is always required): AVAILABLE 1.0, EMPTY 0.5, UNAVAILABLE 0.0. */
export const evidenceCompleteness = (
  category: IssueCategory | undefined,
  ctx: EvidenceContext,
  results: readonly SourceResult[],
): number => {
  const required = requiredSources(category, ctx);
  let sumX2 = 0n;
  for (const src of required) {
    const found = results.find((r) => r.source === src);
    sumX2 += found ? STATUS_SCORE_X2[found.status] : 0n;
  }
  return roundHalfUpToConfidence(sumX2, 2n * BigInt(required.length));
};

export const windowLimited = (results: readonly SourceResult[]): boolean =>
  results.some((r) => r.source === 'T24' && r.window_limited);

export interface PolicyConfidenceInput {
  rule_match_score: number;
  best_precedent: { combined_score: number; outcome_matches: boolean } | undefined;
}

const CAP_FULL = 10000;
const CAP_NO_PRECEDENT = 8500;
const CAP_CONTRADICTED = 6000;
const PRECEDENT_THRESHOLD = 7000;

/**
 * Which retrieved precedent drives the cap (BR-08 `[inferred]`, user decision recorded in docs/ai-governance-live-validation.md): the
 * best-ranked precedent whose outcome agrees with the proposed outcome. If none agrees, the top precedent is used and is a
 * contradiction, so the 0.60 cap still applies. `hits` must already be ranked by similarity, best first.
 */
export const selectCapPrecedent = (
  hits: ReadonlyArray<{ outcome: string; similarity: number }>,
  proposed_outcome: string,
): PolicyConfidenceInput['best_precedent'] => {
  const top = hits[0];
  if (!top) return undefined;
  const agreeing = hits.find((h) => h.outcome === proposed_outcome);
  if (agreeing) return { combined_score: agreeing.similarity, outcome_matches: true };
  return { combined_score: top.similarity, outcome_matches: false };
};

export const policyConfidence = (i: PolicyConfidenceInput): number => {
  const p = i.best_precedent;
  let cap = CAP_NO_PRECEDENT;
  if (p) {
    if (!p.outcome_matches) cap = CAP_CONTRADICTED;
    else if (p.combined_score >= PRECEDENT_THRESHOLD) cap = CAP_FULL;
  }
  return Math.min(i.rule_match_score, cap);
};

export interface Components {
  triage_confidence?: number | undefined;
  evidence_completeness?: number | undefined;
  policy_confidence?: number | undefined;
  draft_compliance_score?: number | undefined;
}

const part = (v: number | undefined): bigint => {
  const n = v ?? 0;
  if (!Number.isInteger(n) || n < 0 || n > CONFIDENCE_SCALE) throw new RangeError('component out of range');
  return BigInt(n);
};

/** 0.25 t + 0.25 e + 0.30 p + 0.20 d, exact integer arithmetic, half-up to four places. Missing counts 0. */
export const compositeConfidence = (c: Components): number => {
  const weighted =
    25n * part(c.triage_confidence) +
    25n * part(c.evidence_completeness) +
    30n * part(c.policy_confidence) +
    20n * part(c.draft_compliance_score);
  // weighted is in hundredths of a ten-thousandth; divide by 100 rounding half-up.
  return Number((2n * weighted + 100n) / 200n);
};
