// Human review queue rows. A review is opened for every HITL route (status PENDING) and closed by a reviewer action.
import type { Authority, GateReason, Priority, ReviewStatus } from '@clearview/shared';
import { pgEnumArray, type Tx } from './sql.ts';

const ts = (c: string): string => `to_char(${c} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export interface ReviewInsert {
  review_id: string;
  complaint_id: string;
  queue_level: Authority;
  priority: Priority;
  reasons: readonly GateReason[];
  opened_at: string;
  sla_due_at: string;
}

export const insertReview = async (tx: Tx, r: ReviewInsert): Promise<void> => {
  await tx.query(
    `INSERT INTO human_reviews(review_id, complaint_id, queue_level, priority, reasons, status, opened_at, sla_due_at)
     VALUES ($1,$2,$3::"Authority",$4::"Priority",$5::"GateReason"[],'PENDING',$6,$7)`,
    [r.review_id, r.complaint_id, r.queue_level, r.priority, pgEnumArray(r.reasons), r.opened_at, r.sla_due_at],
  );
};

export interface ReviewRow {
  review_id: string;
  complaint_id: string;
  queue_level: Authority;
  priority: Priority;
  reasons: GateReason[];
  status: ReviewStatus;
  assigned_role: Authority | null;
  reviewer_id: string | null;
  action: string | null;
  justification_note: string | null;
  opened_at: string;
  closed_at: string | null;
  sla_due_at: string;
}

const REVIEW_COLS = `review_id, complaint_id, queue_level, priority, reasons, status, assigned_role, reviewer_id, action, justification_note,
  ${ts('opened_at')} AS opened_at, ${ts('closed_at')} AS closed_at, ${ts('sla_due_at')} AS sla_due_at`;

export const openReview = async (tx: Tx, complaintId: string): Promise<ReviewRow | undefined> =>
  (
    await tx.query<ReviewRow>(
      `SELECT ${REVIEW_COLS} FROM human_reviews WHERE complaint_id = $1 AND status IN ('PENDING','IN_REVIEW')
       ORDER BY opened_at DESC, review_id DESC LIMIT 1`,
      [complaintId],
    )
  )[0];

export const listReviews = async (tx: Tx, complaintId: string): Promise<ReviewRow[]> =>
  tx.query<ReviewRow>(`SELECT ${REVIEW_COLS} FROM human_reviews WHERE complaint_id = $1 ORDER BY opened_at, review_id`, [complaintId]);

export const nextReviewNumber = async (tx: Tx, complaintId: string): Promise<number> =>
  Number((await tx.query<{ n: string }>('SELECT count(*)::text AS n FROM human_reviews WHERE complaint_id = $1', [complaintId]))[0]?.n ?? 0) + 1;

export const closeReview = async (
  tx: Tx,
  reviewId: string,
  p: { status: ReviewStatus; reviewer_id: string; assigned_role: Authority; action: string; note?: string | undefined; closed_at: string },
): Promise<void> => {
  await tx.query(
    `UPDATE human_reviews SET status = $2::"ReviewStatus", reviewer_id = $3, assigned_role = $4::"Authority", action = $5,
       justification_note = $6, closed_at = $7 WHERE review_id = $1`,
    [reviewId, p.status, p.reviewer_id, p.assigned_role, p.action, p.note ?? null, p.closed_at],
  );
};

export const markInReview = async (tx: Tx, reviewId: string, reviewerId: string, role: Authority): Promise<void> => {
  await tx.query(
    `UPDATE human_reviews SET status = 'IN_REVIEW', reviewer_id = $2, assigned_role = $3::"Authority" WHERE review_id = $1 AND status = 'PENDING'`,
    [reviewId, reviewerId, role],
  );
};

/** An override above the actor's level keeps the case in HITL, reassigned to the new level (BR-10). */
export const reassignReview = async (tx: Tx, reviewId: string, queueLevel: Authority): Promise<void> => {
  await tx.query(
    `UPDATE human_reviews SET status = 'PENDING', queue_level = $2::"Authority", reviewer_id = NULL, assigned_role = NULL
     WHERE review_id = $1 AND status IN ('PENDING','IN_REVIEW')`,
    [reviewId, queueLevel],
  );
};
