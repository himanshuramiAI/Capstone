// BR-01 priority and sentiment banding. Pure and deterministic. Priority is upgrade-only.
import type { IssueCategory, P1Trigger, Priority, Sentiment } from './enums.ts';

export interface PriorityInput {
  issue_category: IssueCategory | undefined;
  vulnerability: boolean;
  deadline_under_48h: boolean;
  legal_threat: boolean;
  hardship_lockout: boolean;
  atm_cash_dispense_failure: boolean;
  redress_over_150: boolean;
  repeat_within_90d: boolean;
  /** Priority already held by the case; the result is never lower. */
  prior?: Priority | undefined;
  prior_p1_triggers?: readonly P1Trigger[] | undefined;
}

export interface PriorityResult {
  priority: Priority;
  p1_triggers: P1Trigger[];
}

const RANK: Readonly<Record<Priority, number>> = { P1: 1, P2: 2, P3: 3 };
const higher = (a: Priority, b: Priority): Priority => (RANK[a] <= RANK[b] ? a : b);

const defaultTier = (c: IssueCategory | undefined): Priority => (c === 'UNAUTHORISED_TRANSACTION' ? 'P2' : 'P3');

export const assignPriority = (i: PriorityInput): PriorityResult => {
  const fired: P1Trigger[] = [];
  if (i.vulnerability) fired.push('VULNERABILITY');
  if (i.deadline_under_48h) fired.push('DEADLINE_UNDER_48H');
  if (i.legal_threat) fired.push('LEGAL_THREAT');
  if (i.hardship_lockout) fired.push('HARDSHIP_LOCKOUT');
  for (const t of i.prior_p1_triggers ?? []) if (!fired.includes(t)) fired.push(t);

  let p: Priority = defaultTier(i.issue_category);
  if (i.issue_category === 'ATM_PAYMENT_FAILURE' && i.atm_cash_dispense_failure) p = higher(p, 'P2');
  if (i.redress_over_150 || i.repeat_within_90d) p = higher(p, 'P2');
  if (fired.length > 0) p = 'P1';
  if (i.prior) p = higher(p, i.prior);

  const order: P1Trigger[] = ['VULNERABILITY', 'DEADLINE_UNDER_48H', 'LEGAL_THREAT', 'HARDSHIP_LOCKOUT'];
  return { priority: p, p1_triggers: order.filter((t) => fired.includes(t)) };
};

/** BR-01 / data-contracts Sentiment: score rounded to two decimals, then banded. Never set by a model. */
export const sentimentLabel = (score: number): Sentiment => {
  if (!Number.isFinite(score) || score < -1 || score > 1) throw new RangeError('sentiment_score must be in -1..1');
  const hundredths = Math.round(score * 100 + Number.EPSILON * Math.sign(score));
  if (hundredths <= -25) return 'NEGATIVE';
  if (hundredths >= 25) return 'POSITIVE';
  return 'NEUTRAL';
};
