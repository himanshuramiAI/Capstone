// AGT-04 Draft. The model writes tone and structure only. Redress figures, the complaint reference, the outcome and the FOS
// rights paragraph are inserted by code from the decision, so the letter can never disagree with the numbers (C3).
import { redressLine, runLetterChecklist, type ChecklistResult, type LetterType, type Outcome } from '@clearview/shared';
import { AGENT_BUDGET_MS, loadPrompt, type AgentDeps } from '../common.ts';
import { draftModelSchema } from '../schemas.ts';

export const DRAFT_PROMPT_VERSION = 'draft.v2';

export interface DraftDecision {
  direct_loss: string;
  di_amount: string;
  interest_amount: string;
  total_redress: string;
}

export interface DraftInput {
  complaint_id: string;
  outcome: Outcome;
  decision: DraftDecision;
  vulnerable: boolean;
  has_vuln_12: boolean;
  marker_ids: readonly string[];
  /** Pipeline clock at drafting time. */
  as_of: string;
  src_due_at: string;
}

export interface DraftResult {
  letter_type: LetterType;
  subject: string;
  body: string;
  checklist: ChecklistResult;
  draft_compliance_score: number;
  model_id: string;
}

/** SRC when dispatch is expected on or before `src_due_at`, otherwise a final response (agent-register AGT-04). */
export const letterTypeFor = (asOf: string, srcDueAt: string): LetterType => (Date.parse(asOf) <= Date.parse(srcDueAt) ? 'SRC' : 'FINAL_RESPONSE');

export const FOS_PARAGRAPH =
  'If you are not happy with this response you may refer your complaint to the Financial Ombudsman Service within 6 months of our final response, or if we have not responded within 8 weeks.';

/**
 * AI-use disclosure and the right to a person's review. Inserted by code, never written by the model. [synthesized] wording:
 * Compliance must approve the final text before real use (OPEN-ITEMS, decision 4).
 */
export const AI_TRANSPARENCY_PARAGRAPH =
  'We used automated tools to help prepare this response, and our staff review it under our complaints procedure. You can ask at any time for a member of our team to look at your complaint again.';

export const draftModelInput = (i: DraftInput, type: LetterType) => ({
  complaint_id: i.complaint_id,
  letter_type: type,
  outcome: i.outcome,
  vulnerable: i.vulnerable,
  has_vuln_12: i.has_vuln_12,
});

/** Deterministic assembly: model prose plus decision figures plus mandatory statements. */
export const assembleBody = (
  i: DraftInput,
  type: LetterType,
  m: { opening: string; outcome_statement: string; support_paragraph: string | null; closing: string },
): string => {
  const parts = ['Dear Customer,', `Our reference for your complaint is ${i.complaint_id}.`, m.opening, m.outcome_statement];
  if (i.vulnerable && m.support_paragraph) parts.push(m.support_paragraph);
  if (i.decision.total_redress !== '0.00') parts.push(redressLine(i.decision));
  parts.push(type === 'SRC' ? 'This letter is our summary resolution communication.' : 'This letter is our final response.');
  parts.push(FOS_PARAGRAPH, AI_TRANSPARENCY_PARAGRAPH, m.closing);
  return parts.join('\n\n');
};

export const runDraft = async (deps: AgentDeps, i: DraftInput, timeoutMs: number = AGENT_BUDGET_MS['AGT-04']): Promise<DraftResult> => {
  const type = letterTypeFor(i.as_of, i.src_due_at);
  const out = await deps.model.complete({
    agent_id: 'AGT-04',
    prompt_version: DRAFT_PROMPT_VERSION,
    input: draftModelInput(i, type),
    schema: draftModelSchema,
    system_prompt: loadPrompt('draft.v2.md'),
    model_id: deps.models.strong,
    timeout_ms: timeoutMs,
  });
  const body = assembleBody(i, type, out.output);
  const checklist = runLetterChecklist({ type, body }, i.decision, {
    complaint_id: i.complaint_id,
    outcome: i.outcome,
    vulnerable: i.vulnerable,
    has_vuln_12: i.has_vuln_12,
    dispatch_at: i.as_of,
    src_due_at: i.src_due_at,
    marker_ids: i.marker_ids,
  });
  return { letter_type: type, subject: out.output.subject, body, checklist, draft_compliance_score: checklist.score, model_id: out.model_id };
};
