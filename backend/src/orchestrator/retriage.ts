// Re-triage (BR-10): re-runs the pipeline from AGT-01 with the reviewer's hint. At most two per case; the third request
// is refused and must be escalated. The service only prepares the case (audit, state, counter, review row); the caller
// then runs `runPipeline(d, id, { retriage_hint })`, which accepts a case in RETRIAGE_REQUESTED.
import { retriageAllowed } from '@clearview/shared';
import { bumpRetriage, moveTo } from '../persistence/complaints.ts';
import { closeReview } from '../persistence/reviews.ts';
import { insertReviewAction } from '../persistence/review-actions.ts';
import type { OrchestratorDeps } from './context.ts';
import { emit } from './context.ts';
import { beginReview, loadOpenCase, newActionId, refuse, reviewerActor, ReviewError, type Reviewer } from './review-common.ts';

export interface RetriageStarted {
  complaint_id: string;
  retriage_count: number;
  retriage_hint: string;
}

export const startRetriage = async (d: OrchestratorDeps, id: string, who: Reviewer, hint: string): Promise<RetriageStarted> => {
  const note = hint.trim();
  if (note.length === 0 || note.length > 2000) throw new ReviewError(400, 'INVALID_REQUEST');
  const o = await loadOpenCase(d, id);
  if (!retriageAllowed(o.f.c.retriage_count)) {
    return refuse(d, o, who, 'RETRIAGE', 409, 'RETRIAGE_LIMIT_REACHED');
  }
  await beginReview(d, o, who);
  const count = o.f.c.retriage_count + 1;
  // The hint is reviewer guidance; it is kept in review_actions, not in the audit payload.
  await emit(d, id, 'RETRIAGE_REQUESTED', reviewerActor(who), { review_id: o.review.review_id, retriage_count: count, hint_given: true });
  await d.sql.transaction(async (tx) => {
    await moveTo(tx, id, 'RETRIAGE_REQUESTED');
    await bumpRetriage(tx, id);
    await insertReviewAction(tx, {
      action_id: newActionId(),
      review_id: o.review.review_id,
      action_type: 'RETRIAGE',
      actor_role: who.role,
      reviewer_id: who.id,
      note,
    });
    await closeReview(tx, o.review.review_id, {
      status: 'RETRIAGE_REQUESTED',
      reviewer_id: who.id,
      assigned_role: who.role,
      action: 'RETRIAGE',
      note,
      closed_at: d.clock.now().toISOString(),
    });
  });
  return { complaint_id: id, retriage_count: count, retriage_hint: note };
};
