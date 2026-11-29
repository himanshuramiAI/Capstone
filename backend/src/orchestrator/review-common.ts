// Shared plumbing for reviewer actions (BR-10): case loading, refusal recording and the HITL_PENDING -> IN_REVIEW step.
// A refusal is stored twice, as a REFUSED row in review_actions and as an audit event, before the caller sees the error.
// The audit enum has no dedicated refusal type (data-contracts §3 fixes the 24 types), so a refusal is recorded as
// HITL_QUEUED with payload.action = 'REFUSED': the case stays queued. [inferred]
import { randomUUID } from 'node:crypto';
import { parsePence, requiredAuthority, type Authority } from '@clearview/shared';
import { getComplaint, moveTo } from '../persistence/complaints.ts';
import { latestDecision } from '../persistence/policy.ts';
import { markInReview, openReview, type ReviewRow } from '../persistence/reviews.ts';
import { insertReviewAction, type ReviewActionType } from '../persistence/review-actions.ts';
import { emit, userActor, type Actor, type OrchestratorDeps } from './context.ts';
import { loadFacts, type Facts } from './facts.ts';

/** Raised for every refusal or invalid request; the API layer turns it into a generic body plus any safe extras. */
export class ReviewError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(code);
    this.name = 'ReviewError';
  }
}

export interface Reviewer {
  /** Verified JWT subject, for example REV-TEAMLEAD-01. */
  id: string;
  role: Authority;
}

export interface OpenCase {
  f: Facts;
  review: ReviewRow;
  /** Recomputed from the latest decision, never trusted from storage. */
  required: Authority;
}

export const reviewerActor = (r: Reviewer): Actor => userActor(r.id, r.role);

export const newActionId = (): string => `ACT-${randomUUID()}`;

/** The case must be waiting for (or in) human review and have an open review row. */
export const loadOpenCase = async (d: OrchestratorDeps, id: string): Promise<OpenCase> => {
  if (!(await getComplaint(d.sql, id))) throw new ReviewError(404, 'NOT_FOUND');
  const f = await loadFacts(d.sql, id);
  if (f.c.status !== 'HITL_PENDING' && f.c.status !== 'IN_REVIEW') throw new ReviewError(409, 'INVALID_STATE');
  const review = await openReview(d.sql, id);
  if (!review) throw new ReviewError(409, 'INVALID_STATE');
  const decision = await latestDecision(d.sql, id);
  const required = requiredAuthority({
    total_pence: decision ? parsePence(decision.total_redress) : 0n,
    legal_threat: f.c.legal_threat,
    vulnerable: f.vulnerable,
  });
  return { f, review, required };
};

/** Records the refusal (action row, then audit event) and throws. Never returns. */
export const refuse = async (
  d: OrchestratorDeps,
  o: OpenCase,
  who: Reviewer,
  attempted: ReviewActionType,
  status: number,
  code: string,
  extra: Record<string, unknown> = {},
): Promise<never> => {
  await emit(d, o.f.c.complaint_id, 'HITL_QUEUED', reviewerActor(who), {
    action: 'REFUSED',
    attempted,
    reason: code,
    review_id: o.review.review_id,
    required_authority: o.required,
  });
  await d.sql.transaction((tx) =>
    insertReviewAction(tx, {
      action_id: newActionId(),
      review_id: o.review.review_id,
      action_type: 'REFUSED',
      actor_role: who.role,
      reviewer_id: who.id,
      note: `${attempted}: ${code}`,
    }),
  );
  throw new ReviewError(status, code, extra);
};

/** First action on a queued case: the reviewer opens it (HITL_PENDING -> IN_REVIEW). */
export const beginReview = async (d: OrchestratorDeps, o: OpenCase, who: Reviewer): Promise<void> => {
  if (o.f.c.status !== 'HITL_PENDING') return;
  await d.sql.transaction(async (tx) => {
    await moveTo(tx, o.f.c.complaint_id, 'IN_REVIEW');
    await markInReview(tx, o.review.review_id, who.id, who.role);
  });
};
