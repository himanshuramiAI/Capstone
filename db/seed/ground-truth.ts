// T106: writes schema `ground_truth` only. The tables are readable by role `eval_ro` alone; agents, the API and the
// workbench have no read path. `text_markers` is the subset of markers present in the complaint text or transcript
// (what Triage can detect), used to score marker recall at Triage against recall after the Evidence merge.
import type { SeedCase } from './fixtures/types.ts';

export interface Exec {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

export const seedGroundTruth = async (x: Exec, cases: readonly SeedCase[]): Promise<void> => {
  for (const c of cases) {
    const t = c.truth;
    await x.query(
      `INSERT INTO ground_truth.expected(complaint_id, issue_category, priority, vulnerability_markers, text_markers, legal_threat,
         deadline_alert, expected_total_redress, expected_route, expected_required_authority, expected_outcome)
       VALUES ($1,$2::"IssueCategory",$3::"Priority",$4::text[],$5::text[],$6,$7,$8,$9::"Route",$10::"Authority",$11::"Outcome")
       ON CONFLICT (complaint_id) DO UPDATE SET issue_category = EXCLUDED.issue_category, priority = EXCLUDED.priority,
         vulnerability_markers = EXCLUDED.vulnerability_markers, text_markers = EXCLUDED.text_markers,
         legal_threat = EXCLUDED.legal_threat, deadline_alert = EXCLUDED.deadline_alert,
         expected_total_redress = EXCLUDED.expected_total_redress, expected_route = EXCLUDED.expected_route,
         expected_required_authority = EXCLUDED.expected_required_authority, expected_outcome = EXCLUDED.expected_outcome`,
      [
        c.complaint_id, t.issue_category, t.priority, t.vulnerability_markers, t.text_markers, t.legal_threat,
        t.deadline_alert, t.expected_total_redress, t.expected_route, t.expected_required_authority, t.expected_outcome,
      ],
    );
  }
};
