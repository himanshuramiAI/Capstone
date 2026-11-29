// Reviewer actions (BR-10, FR-023 to FR-028). Authority is enforced here on every approve and override; the role comes only from
// the verified token. Each action: authority check, audit event (MCP-T04) first, then state through the state machine.
import {
  canApprove,
  computeOverride,
  confidenceToString,
  isValidOverrideNote,
  lineDiff,
  mergeGateReasons,
  overrideDisposition,
  runLetterChecklist,
  withRedressBreakdown,
  type ApprovalBasis,
  type Authority,
  type DiBand,
} from '@clearview/shared';
import { moveTo, saveApproval, saveGate } from '../persistence/complaints.ts';
import { appendLetterVersion, latestLetter, type LetterRow } from '../persistence/letters.ts';
import { approveDecision, countDecisions, insertDecision, latestAssessment, latestDecision } from '../persistence/policy.ts';
import { closeReview, reassignReview } from '../persistence/reviews.ts';
import { insertReviewAction } from '../persistence/review-actions.ts';
import { emit, type OrchestratorDeps } from './context.ts';
import { dispatchLetter } from './dispatch.ts';
import { loadFacts, mandatoryFailure } from './facts.ts';
import { computeGate, gatePayload } from './gate-service.ts';
import { reassess } from './priority-service.ts';
import { startRetriage, type RetriageStarted } from './retriage.ts';
import {
  ReviewError,
  beginReview,
  loadOpenCase,
  newActionId,
  refuse,
  reviewerActor,
  type OpenCase,
  type Reviewer,
} from './review-common.ts';

export { ReviewError, type Reviewer };

const MONEY = /^\d+\.\d{2}$/;

/** A reviewer must be at or above the case's current required authority to approve or override its redress. */
const requireAuthority = async (d: OrchestratorDeps, o: OpenCase, who: Reviewer, attempted: 'APPROVE' | 'OVERRIDE'): Promise<ApprovalBasis> => {
  const verdict = canApprove(who.role, o.required);
  if (verdict.allowed) return verdict.approval_basis;
  return refuse(d, o, who, attempted, 403, 'INSUFFICIENT_AUTHORITY', { required_authority: o.required });
};

export interface OverrideRequest {
  di_band: DiBand;
  direct_loss: string;
  interest_amount?: string | undefined;
  justification_note: string;
}

const validAmounts = (r: { direct_loss: string; interest_amount?: string | undefined }): boolean =>
  MONEY.test(r.direct_loss) && (r.interest_amount === undefined || MONEY.test(r.interest_amount));

export interface OverridePreview {
  total_redress: string;
  required_authority: Authority;
}

export const previewOverride = async (d: OrchestratorDeps, id: string, req: Omit<OverrideRequest, 'justification_note'>): Promise<OverridePreview> => {
  if (!validAmounts(req)) throw new ReviewError(400, 'INVALID_REQUEST');
  const o = await loadOpenCase(d, id);
  const r = computeOverride({
    di_band: req.di_band,
    direct_loss: req.direct_loss,
    interest_amount: req.interest_amount ?? '0.00',
    legal_threat: o.f.c.legal_threat,
    vulnerable: o.f.vulnerable,
  });
  return { total_redress: r.total_redress, required_authority: r.required_authority };
};

/** Approve and dispatch. Needs role >= required authority and a letter passing C1, C3 and C8 (BR-10). */
export const approve = async (d: OrchestratorDeps, id: string, who: Reviewer): Promise<void> => {
  const o = await loadOpenCase(d, id);
  const basis = await requireAuthority(d, o, who, 'APPROVE');
  const letter = await latestLetter(d.sql, id);
  if (!letter || mandatoryFailure(letter)) return refuse(d, o, who, 'APPROVE', 422, 'LETTER_COMPLIANCE_FAIL');

  await beginReview(d, o, who);
  await emit(d, id, 'HUMAN_APPROVED', reviewerActor(who), {
    review_id: o.review.review_id,
    approval_basis: basis,
    required_authority: o.required,
    letter_id: letter.letter_id,
    letter_version: letter.version,
  });
  await d.sql.transaction(async (tx) => {
    await moveTo(tx, id, 'HUMAN_APPROVED');
    await insertReviewAction(tx, { action_id: newActionId(), review_id: o.review.review_id, action_type: 'APPROVE', actor_role: who.role, reviewer_id: who.id });
    await closeReview(tx, o.review.review_id, {
      status: 'APPROVED',
      reviewer_id: who.id,
      assigned_role: who.role,
      action: 'APPROVE',
      closed_at: d.clock.now().toISOString(),
    });
  });

  const outcome = await dispatchLetter(d, id, 'HUMAN', reviewerActor(who));
  if (outcome === 'DISPATCHED') {
    const decision = await latestDecision(d.sql, id);
    await d.sql.transaction(async (tx) => {
      await saveApproval(tx, id, basis);
      if (decision) await approveDecision(tx, decision.decision_id, basis, who.id);
    });
  }
};

/** New redress decision row (never an UPDATE), recomputed authority, letter breakdown and gate. Never clears a gate reason. */
export const override = async (
  d: OrchestratorDeps,
  id: string,
  who: Reviewer,
  req: OverrideRequest,
): Promise<{ disposition: 'RETAINED' | 'REASSIGNED'; required_authority: Authority }> => {
  if (!validAmounts(req) || !isValidOverrideNote(req.justification_note)) throw new ReviewError(400, 'INVALID_REQUEST');
  const note = req.justification_note.trim();
  const o = await loadOpenCase(d, id);
  await requireAuthority(d, o, who, 'OVERRIDE');
  const previous = await latestDecision(d.sql, id);
  const policy = await latestAssessment(d.sql, id);
  const letter = await latestLetter(d.sql, id);
  if (!previous || !policy || !letter || !o.f.c.src_due_at) throw new ReviewError(409, 'INVALID_STATE');

  const next = computeOverride({
    di_band: req.di_band,
    direct_loss: req.direct_loss,
    interest_amount: req.interest_amount ?? '0.00',
    legal_threat: o.f.c.legal_threat,
    vulnerable: o.f.vulnerable,
  });
  const disposition = overrideDisposition(who.role, next.required_authority);
  const decisionId = `RD-${id}-OV${String((await countDecisions(d.sql, id)) + 1).padStart(2, '0')}`;

  await beginReview(d, o, who);
  await emit(d, id, 'REDRESS_OVERRIDDEN', reviewerActor(who), {
    review_id: o.review.review_id,
    from_decision: previous.decision_id,
    to_decision: decisionId,
    before: { direct_loss: previous.direct_loss, di_band: previous.di_band, interest_amount: previous.interest_amount, total_redress: previous.total_redress },
    after: { direct_loss: next.direct_loss, di_band: req.di_band, interest_amount: next.interest_amount, total_redress: next.total_redress },
    required_authority_before: o.required,
    required_authority_after: next.required_authority,
    disposition,
    justification_note: note,
  });
  await d.sql.transaction(async (tx) => {
    await insertDecision(tx, {
      decision_id: decisionId,
      complaint_id: id,
      direct_loss: next.direct_loss,
      di_band: req.di_band,
      di_amount: next.di_amount,
      deprivation_days: previous.deprivation_days,
      interest_amount: next.interest_amount,
      total_redress: next.total_redress,
      required_authority: next.required_authority,
      override_of: previous.decision_id,
      override_note: note,
    });
    await insertReviewAction(tx, { action_id: newActionId(), review_id: o.review.review_id, action_type: 'OVERRIDE', actor_role: who.role, reviewer_id: who.id, note });
  });

  // The letter breakdown follows the decision (C3). A new version is added only when the text actually changes.
  const body = withRedressBreakdown(letter.body, next);
  if (body !== letter.body) {
    await saveLetterVersion(d, id, who, letter, body, 'REDRESS_OVERRIDE');
  }

  await reassess(d, id);
  // The gate is re-evaluated from stored facts; earlier reasons are kept (override cannot clear a gate reason).
  const gate = await computeGate(d, id);
  const merged = mergeGateReasons(o.f.c.gate_reasons, gate.decision.gate_reasons);
  await emit(d, id, 'GATE_EVALUATED', reviewerActor(who), { ...gatePayload(gate), route: 'HITL', gate_reasons: merged, trigger: 'OVERRIDE' });
  await d.sql.transaction(async (tx) => {
    await saveGate(tx, id, {
      route: 'HITL',
      gate_reasons: merged,
      composite_confidence: confidenceToString(gate.decision.composite_confidence),
      total_redress: gate.decision.total_redress,
      required_authority: gate.required_authority,
    });
    if (disposition === 'REASSIGNED') {
      await reassignReview(tx, o.review.review_id, next.required_authority);
      await moveTo(tx, id, 'HITL_PENDING');
    }
  });
  return { disposition, required_authority: next.required_authority };
};

/** Inserts letter version n+1 with the checklist re-run on the new text, then audits the text diff. */
const saveLetterVersion = async (
  d: OrchestratorDeps,
  id: string,
  who: Reviewer,
  prev: LetterRow,
  body: string,
  reason: 'REVIEWER_EDIT' | 'REDRESS_OVERRIDE',
): Promise<LetterRow> => {
  const f = await loadFacts(d.sql, id);
  const decision = await latestDecision(d.sql, id);
  const policy = await latestAssessment(d.sql, id);
  if (!decision || !policy || !f.c.src_due_at) throw new ReviewError(409, 'INVALID_STATE');
  const checklist = runLetterChecklist({ type: prev.letter_type, body }, decision, {
    complaint_id: id,
    outcome: policy.outcome,
    vulnerable: f.vulnerable,
    has_vuln_12: f.has_vuln_12,
    dispatch_at: d.clock.now().toISOString(),
    src_due_at: f.c.src_due_at,
    marker_ids: f.applied,
  });
  const diff = lineDiff(prev.body, body);
  await emit(d, id, 'LETTER_EDITED', reviewerActor(who), {
    reason,
    from_version: prev.version,
    to_version: prev.version + 1,
    diff,
    compliance_score: confidenceToString(checklist.score),
    failed_checks: checklist.checks.filter((c) => !c.passed).map((c) => c.check_id),
  });
  return d.sql.transaction((tx) =>
    appendLetterVersion(tx, {
      complaint_id: id,
      letter_type: prev.letter_type,
      subject: prev.subject,
      body,
      author: who.id,
      compliance_checks: checklist.checks.map((c) => ({ check_id: c.check_id, passed: c.passed, detail: c.detail })),
      draft_compliance_score: checklist.score,
    }),
  );
};

/** Inline letter editor: saving creates letter.version n+1 and re-runs BR-09 on the whole text. */
export const editLetter = async (d: OrchestratorDeps, id: string, who: Reviewer, body: string): Promise<LetterRow> => {
  if (body.trim().length === 0 || body.length > 20_000) throw new ReviewError(400, 'INVALID_REQUEST');
  const o = await loadOpenCase(d, id);
  const prev = await latestLetter(d.sql, id);
  if (!prev) throw new ReviewError(409, 'INVALID_STATE');
  await beginReview(d, o, who);
  const saved = await saveLetterVersion(d, id, who, prev, body, 'REVIEWER_EDIT');
  await d.sql.transaction((tx) =>
    insertReviewAction(tx, {
      action_id: newActionId(),
      review_id: o.review.review_id,
      action_type: 'EDIT_LETTER',
      actor_role: who.role,
      reviewer_id: who.id,
      note: `version ${saved.version}`,
    }),
  );
  return saved;
};

/** Re-triage: the third request is refused (409). The caller then runs the pipeline from AGT-01 with the hint. */
export const requestRetriage = (d: OrchestratorDeps, id: string, who: Reviewer, hint: string): Promise<RetriageStarted> =>
  startRetriage(d, id, who, hint);

/** Escalate to Investigations: terminal ESCALATED with a reason. No investigation workflow is built. */
export const escalate = async (d: OrchestratorDeps, id: string, who: Reviewer, reason: string): Promise<void> => {
  const text = reason.trim();
  if (text.length === 0 || text.length > 2000) throw new ReviewError(400, 'INVALID_REQUEST');
  const o = await loadOpenCase(d, id);
  await beginReview(d, o, who);
  await emit(d, id, 'ESCALATED', reviewerActor(who), { review_id: o.review.review_id, reason: text });
  await d.sql.transaction(async (tx) => {
    await moveTo(tx, id, 'ESCALATED');
    await insertReviewAction(tx, { action_id: newActionId(), review_id: o.review.review_id, action_type: 'ESCALATE', actor_role: who.role, reviewer_id: who.id, note: text });
    await closeReview(tx, o.review.review_id, {
      status: 'ESCALATED',
      reviewer_id: who.id,
      assigned_role: who.role,
      action: 'ESCALATE',
      note: text,
      closed_at: d.clock.now().toISOString(),
    });
  });
};
