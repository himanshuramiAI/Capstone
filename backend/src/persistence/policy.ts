// Policy assessments and redress decisions. Redress decisions are insert-only: an override adds a row with override_of.
import type { Authority, ApprovalBasis, DiBand, DispRule, Outcome } from '@clearview/shared';
import type { Tx } from './sql.ts';

export interface PolicyInsert {
  assessment_id: string;
  complaint_id: string;
  disp_rule: DispRule;
  outcome: Outcome;
  outcome_rationale: string;
  precedent_matches: unknown;
  rule_match_score: string;
  policy_confidence: string;
  model_id: string;
  index_version: string;
}

export const insertAssessment = async (tx: Tx, p: PolicyInsert): Promise<void> => {
  await tx.query(
    `INSERT INTO policy_assessments(assessment_id, complaint_id, disp_rule, outcome, outcome_rationale, precedent_matches,
       rule_match_score, policy_confidence, model_id, index_version)
     VALUES ($1,$2,$3::"DispRule",$4::"Outcome",$5,$6::jsonb,$7,$8,$9,$10) ON CONFLICT (assessment_id) DO NOTHING`,
    [p.assessment_id, p.complaint_id, p.disp_rule, p.outcome, p.outcome_rationale, JSON.stringify(p.precedent_matches), p.rule_match_score, p.policy_confidence, p.model_id, p.index_version],
  );
};

export interface PolicyRow {
  assessment_id: string;
  disp_rule: DispRule;
  outcome: Outcome;
  outcome_rationale: string;
  precedent_matches: unknown;
  rule_match_score: string;
  policy_confidence: string;
  model_id: string;
  index_version: string;
}

export const latestAssessment = async (tx: Tx, id: string): Promise<PolicyRow | undefined> =>
  (
    await tx.query<PolicyRow>(
      `SELECT assessment_id, disp_rule, outcome, outcome_rationale, precedent_matches, rule_match_score::text AS rule_match_score,
              policy_confidence::text AS policy_confidence, model_id, index_version
       FROM policy_assessments WHERE complaint_id = $1 ORDER BY created_at DESC, assessment_id DESC LIMIT 1`,
      [id],
    )
  )[0];

export interface RedressInsert {
  decision_id: string;
  complaint_id: string;
  direct_loss: string;
  di_band: DiBand;
  di_amount: string;
  deprivation_days: number;
  interest_amount: string;
  total_redress: string;
  required_authority: Authority;
  approval_basis?: ApprovalBasis | undefined;
  approved_by?: string | undefined;
  override_of?: string | undefined;
  override_note?: string | undefined;
}

export const insertDecision = async (tx: Tx, r: RedressInsert): Promise<void> => {
  await tx.query(
    `INSERT INTO redress_decisions(decision_id, complaint_id, direct_loss, di_band, di_amount, deprivation_days, interest_amount,
       total_redress, required_authority, approval_basis, approved_by, override_of, override_note)
     VALUES ($1,$2,$3,$4::"DiBand",$5,$6,$7,$8,$9::"Authority",$10::"ApprovalBasis",$11,$12,$13) ON CONFLICT (decision_id) DO NOTHING`,
    [
      r.decision_id, r.complaint_id, r.direct_loss, r.di_band, r.di_amount, r.deprivation_days, r.interest_amount, r.total_redress,
      r.required_authority, r.approval_basis ?? null, r.approved_by ?? null, r.override_of ?? null, r.override_note ?? null,
    ],
  );
};

export interface RedressRow {
  decision_id: string;
  direct_loss: string;
  di_band: DiBand;
  di_amount: string;
  deprivation_days: number;
  interest_amount: string;
  total_redress: string;
  required_authority: Authority;
  approval_basis: ApprovalBasis | null;
  approved_by: string | null;
  override_of: string | null;
  override_note: string | null;
}

export const latestDecision = async (tx: Tx, id: string): Promise<RedressRow | undefined> =>
  (
    await tx.query<RedressRow>(
      `SELECT decision_id, direct_loss::text AS direct_loss, di_band, di_amount::text AS di_amount, deprivation_days,
              interest_amount::text AS interest_amount, total_redress::text AS total_redress, required_authority, approval_basis,
              approved_by, override_of, override_note
       FROM redress_decisions WHERE complaint_id = $1 ORDER BY created_at DESC, decision_id DESC LIMIT 1`,
      [id],
    )
  )[0];

export const countDecisions = async (tx: Tx, id: string): Promise<number> =>
  Number((await tx.query<{ n: string }>('SELECT count(*)::text AS n FROM redress_decisions WHERE complaint_id = $1', [id]))[0]?.n ?? 0);

/** Records who or what approved the latest decision (SYSTEM_STP_AUTO or a human basis). Amounts are never touched. */
export const approveDecision = async (tx: Tx, decisionId: string, basis: ApprovalBasis, approvedBy: string): Promise<void> => {
  await tx.query('UPDATE redress_decisions SET approval_basis = $2::"ApprovalBasis", approved_by = $3 WHERE decision_id = $1', [decisionId, basis, approvedBy]);
};
