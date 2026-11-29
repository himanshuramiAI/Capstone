// Reviewer operations log (review_actions). INSERT/SELECT only for app_rw: refusals are stored too (US3 scenario 1).
import type { Authority } from '@clearview/shared';
import type { Tx } from './sql.ts';

export type ReviewActionType = 'APPROVE' | 'OVERRIDE' | 'EDIT_LETTER' | 'RETRIAGE' | 'ESCALATE' | 'REFUSED';

export interface ReviewActionInsert {
  action_id: string;
  review_id: string;
  action_type: ReviewActionType;
  actor_role: Authority;
  reviewer_id: string;
  note?: string | undefined;
}

export const insertReviewAction = async (tx: Tx, a: ReviewActionInsert): Promise<void> => {
  await tx.query(
    `INSERT INTO review_actions(action_id, review_id, action_type, actor_role, reviewer_id, note)
     VALUES ($1,$2,$3::"ReviewActionType",$4::"Authority",$5,$6)`,
    [a.action_id, a.review_id, a.action_type, a.actor_role, a.reviewer_id, a.note ?? null],
  );
};

export interface ReviewActionRow {
  action_id: string;
  review_id: string;
  action_type: ReviewActionType;
  actor_role: Authority;
  reviewer_id: string;
  note: string | null;
}

export const listReviewActions = async (tx: Tx, complaintId: string): Promise<ReviewActionRow[]> =>
  tx.query<ReviewActionRow>(
    `SELECT a.action_id, a.review_id, a.action_type, a.actor_role, a.reviewer_id, a.note
     FROM review_actions a JOIN human_reviews r ON r.review_id = a.review_id
     WHERE r.complaint_id = $1 ORDER BY a.created_at, a.action_id`,
    [complaintId],
  );
