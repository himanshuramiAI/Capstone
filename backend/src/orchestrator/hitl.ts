// HITL routing: every HITL route creates a human_reviews row (status PENDING) with reasons and required authority.
import { computeClocks, parsePence, requiredAuthority, type GateReason, type Priority } from '@clearview/shared';
import { moveTo, saveHitlRoute } from '../persistence/complaints.ts';
import { latestDecision } from '../persistence/policy.ts';
import { insertReview, nextReviewNumber, openReview } from '../persistence/reviews.ts';
import { ORC, emit, type OrchestratorDeps } from './context.ts';
import { loadFacts } from './facts.ts';
import { reassess } from './priority-service.ts';

/** Audit first (HITL_QUEUED), then state, route and the review row, then REVIEW_OPENED. */
export const routeToHitl = async (d: OrchestratorDeps, id: string, reasons: readonly GateReason[]): Promise<void> => {
  await reassess(d, id); // guarantees a priority and clocks even when the pipeline stopped early
  const f = await loadFacts(d.sql, id);
  const redress = await latestDecision(d.sql, id);
  const authority = requiredAuthority({
    total_pence: redress ? parsePence(redress.total_redress) : 0n,
    legal_threat: f.c.legal_threat,
    vulnerable: f.vulnerable,
  });
  const priority: Priority = f.c.priority ?? 'P3';
  const sla = f.c.sla_due_at ?? computeClocks(f.c.received_at, priority, d.agents.holidays).sla_due_at.toISOString();

  await emit(d, id, 'HITL_QUEUED', ORC, { reasons, required_authority: authority, priority });
  const reviewId = await d.sql.transaction(async (tx) => {
    if (f.c.status !== 'HITL_PENDING') await moveTo(tx, id, 'HITL_PENDING');
    await saveHitlRoute(tx, id, reasons, authority);
    if (await openReview(tx, id)) return undefined;
    const rid = `REV-${id}-${String(await nextReviewNumber(tx, id)).padStart(2, '0')}`;
    await insertReview(tx, {
      review_id: rid,
      complaint_id: id,
      queue_level: authority,
      priority,
      reasons,
      opened_at: d.clock.now().toISOString(),
      sla_due_at: sla,
    });
    return rid;
  });
  if (reviewId) await emit(d, id, 'REVIEW_OPENED', ORC, { review_id: reviewId, queue_level: authority, priority, reasons });
};
