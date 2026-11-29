// zod schemas for what each model must return (output validation control) and the typed results the agents hand back.
import { z } from 'zod';
import { DI_BANDS, DISP_RULES, ISSUE_CATEGORIES, MARKER_IDS, OUTCOMES } from '@clearview/shared';

/** Decimal string between 0 and 1 (for example "0.9400"). Converted to integer ten-thousandths by code. */
export const confidenceString = z.string().regex(/^(?:0(?:\.\d{1,6})?|1(?:\.0{1,6})?)$/);

export const triageModelSchema = z
  .object({
    issue_category: z.enum(ISSUE_CATEGORIES),
    intent_summary: z.string().min(1).max(280),
    intent_confidence: confidenceString,
    sentiment_score: z.number().min(-1).max(1),
    markers: z.array(z.object({ marker_id: z.enum(MARKER_IDS), confidence: confidenceString, evidence_snippet: z.string().max(300) }).strict()),
    possible_markers: z.array(z.object({ marker_id: z.enum(MARKER_IDS), confidence: confidenceString }).strict()),
    vulnerability_screen_confidence: confidenceString,
    legal_threat: z.boolean(),
    hardship_lockout: z.boolean(),
  })
  .strict();
export type TriageModelOutput = z.infer<typeof triageModelSchema>;

export const evidenceModelSchema = z
  .object({
    loss_refs: z.array(z.string().max(128)),
    deprived_of_funds: z.boolean(),
    deprivation_days: z.number().int().min(0).max(3650),
    high_risk_merchant_seen: z.boolean(),
    evidence_summary: z.string().min(1).max(2000),
  })
  .strict();
export type EvidenceModelOutput = z.infer<typeof evidenceModelSchema>;

export const policyModelSchema = z
  .object({
    disp_rule: z.enum(DISP_RULES),
    outcome: z.enum(OUTCOMES),
    outcome_rationale: z.string().min(1).max(2000),
    di_band: z.enum(DI_BANDS),
    rule_match_score: confidenceString,
  })
  .strict();
export type PolicyModelOutput = z.infer<typeof policyModelSchema>;

export const draftModelSchema = z
  .object({
    subject: z.string().min(1).max(200),
    opening: z.string().min(1).max(600),
    outcome_statement: z.string().min(1).max(600),
    support_paragraph: z.string().max(1200).nullable(),
    closing: z.string().min(1).max(300),
  })
  .strict();
export type DraftModelOutput = z.infer<typeof draftModelSchema>;
