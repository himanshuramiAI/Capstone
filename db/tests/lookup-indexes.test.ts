import { describe, expect, it } from 'vitest';
import { newMigratedDb } from '../../backend/tests/helpers/pglite.ts';

const EXPECTED = [
  'complaints_customer_id_idx',
  'complaints_received_at_idx',
  'policy_assessments_complaint_id_idx',
  'redress_decisions_complaint_id_idx',
  'redress_decisions_override_of_idx',
  'human_reviews_complaint_id_idx',
  'review_actions_review_id_idx',
  'notifications_complaint_id_idx',
  'human_reviews_status_queue_idx',
];

describe('migration 0002 lookup indexes', () => {
  it('creates every lookup index on a freshly migrated database', async () => {
    const db = await newMigratedDb();
    const res = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`,
    );
    const names = new Set(res.rows.map((r) => r.indexname));
    for (const n of EXPECTED) expect(names.has(n), n).toBe(true);
    await db.close();
  });
});
