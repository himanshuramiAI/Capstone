-- Lookup indexes for the paths the API and the pipeline use. Idempotent (IF NOT EXISTS).
-- Not added, because an existing unique constraint already has the column first: complaint_markers, evidence_records,
-- letters and audit_logs on complaint_id.

-- Prior-complaints lookup (PG_PRIOR_COMPLAINTS_90D) and the customer profile join.
CREATE INDEX IF NOT EXISTS complaints_customer_id_idx ON complaints(customer_id);
-- Deadline and time-ordered queue listings.
CREATE INDEX IF NOT EXISTS complaints_received_at_idx ON complaints(received_at);

-- Foreign keys read per case.
CREATE INDEX IF NOT EXISTS policy_assessments_complaint_id_idx ON policy_assessments(complaint_id);
CREATE INDEX IF NOT EXISTS redress_decisions_complaint_id_idx ON redress_decisions(complaint_id);
CREATE INDEX IF NOT EXISTS redress_decisions_override_of_idx ON redress_decisions(override_of);
CREATE INDEX IF NOT EXISTS human_reviews_complaint_id_idx ON human_reviews(complaint_id);
CREATE INDEX IF NOT EXISTS review_actions_review_id_idx ON review_actions(review_id);
CREATE INDEX IF NOT EXISTS notifications_complaint_id_idx ON notifications(complaint_id);

-- Review queue: open reviews by status and level.
CREATE INDEX IF NOT EXISTS human_reviews_status_queue_idx ON human_reviews(status, queue_level);
