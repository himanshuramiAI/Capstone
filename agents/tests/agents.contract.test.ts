// T046: agent contracts. Output schemas accept a valid response and reject malformed output; Evidence uses
// Promise.allSettled so one failed source never fails the agent; AGT-04 cannot alter the amounts it receives.
import { describe, expect, it } from 'vitest';
import {
  AI_TRANSPARENCY_PARAGRAPH,
  AgentOutputInvalidError,
  FOS_PARAGRAPH,
  assembleBody,
  draftModelSchema,
  evidenceModelSchema,
  policyModelSchema,
  runDraft,
  runEvidence,
  triageModelSchema,
  type AgentDeps,
  type CompleteRequest,
  type ModelClient,
  type RestPort,
  type ToolPort,
} from '../src/index.ts';

const triageOk = {
  issue_category: 'DUPLICATE_CHARGES_FEES',
  intent_summary: 'Duplicate overdraft fee',
  intent_confidence: '0.9400',
  sentiment_score: -0.4,
  markers: [],
  possible_markers: [],
  vulnerability_screen_confidence: '0.9500',
  legal_threat: false,
  hardship_lockout: false,
};

describe('agent output schemas (zod, strict)', () => {
  it('accepts a valid triage response and rejects malformed ones', () => {
    expect(triageModelSchema.safeParse(triageOk).success).toBe(true);
    expect(triageModelSchema.safeParse({ ...triageOk, route: 'STP' }).success).toBe(false); // a model can never set route
    expect(triageModelSchema.safeParse({ ...triageOk, issue_category: 'FRAUD' }).success).toBe(false);
    expect(triageModelSchema.safeParse({ ...triageOk, intent_confidence: '1.5' }).success).toBe(false);
    expect(triageModelSchema.safeParse({ ...triageOk, sentiment_score: 2 }).success).toBe(false);
    expect(triageModelSchema.safeParse({ ...triageOk, intent_summary: 'x'.repeat(281) }).success).toBe(false);
  });

  it('accepts and rejects evidence, policy and draft responses', () => {
    const ev = { loss_refs: ['FEE-1'], deprived_of_funds: false, deprivation_days: 0, high_risk_merchant_seen: false, evidence_summary: 'ok' };
    expect(evidenceModelSchema.safeParse(ev).success).toBe(true);
    expect(evidenceModelSchema.safeParse({ ...ev, total_redress: '10.00' }).success).toBe(false);
    const pol = { disp_rule: 'DISP_1_5', outcome: 'UPHELD', outcome_rationale: 'r', di_band: 'MINOR', rule_match_score: '0.9500' };
    expect(policyModelSchema.safeParse(pol).success).toBe(true);
    expect(policyModelSchema.safeParse({ ...pol, total_redress: '60.00' }).success).toBe(false); // amounts are never model output
    expect(policyModelSchema.safeParse({ ...pol, di_band: 'HUGE' }).success).toBe(false);
    const dr = { subject: 's', opening: 'o', outcome_statement: 'u', support_paragraph: null, closing: 'c' };
    expect(draftModelSchema.safeParse(dr).success).toBe(true);
    expect(draftModelSchema.safeParse({ ...dr, redress_total: '99.00' }).success).toBe(false);
  });
});

// A model client that returns a fixed object and validates it, the way every adapter does.
const fixedModel = (output: unknown): ModelClient => ({
  async complete<T>(req: CompleteRequest<T>) {
    const parsed = req.schema.safeParse(output);
    if (!parsed.success) throw new AgentOutputInvalidError();
    return { output: parsed.data, model_id: 'test-model' };
  },
});

describe('model output failing the schema is an agent failure', () => {
  it('throws AgentOutputInvalidError', async () => {
    await expect(fixedModel({ nope: true }).complete({ agent_id: 'AGT-01', prompt_version: 'v', input: {}, schema: triageModelSchema })).rejects.toBeInstanceOf(
      AgentOutputInvalidError,
    );
  });
});

const ok = (rows: unknown[]) => ({ status: 'OK', rows, window_limited: false });

const tools = (t24: 'ok' | 'down'): ToolPort => ({
  async call(_server, _tool, args) {
    if (t24 === 'down') return { status: 'UNAVAILABLE' };
    if (args.query_name === 'T24_ACCOUNTS') return ok([{ account_id: 'ACC-1' }]);
    return ok([{ type: 'FEE', amount: '-35.00', fee_ledger_ref: 'FEE-1', posted_at: '2026-03-01T00:00:00.000Z', description: 'Overdraft fee' }]);
  },
});

const rest: RestPort = {
  async get(source) {
    if (source === 'FSC') return { status: 200, body: { vulnerability_flags: [], prior_cases: [], preferred_channel: 'EMAIL' } };
    return { status: 200, body: {} };
  },
};

const evidenceModel = fixedModel({
  loss_refs: ['FEE-1'],
  deprived_of_funds: false,
  deprivation_days: 0,
  high_risk_merchant_seen: false,
  evidence_summary: 'Reviewed.',
});

const deps = (t24: 'ok' | 'down', restPort: RestPort = rest): AgentDeps => ({
  model: evidenceModel,
  tools: tools(t24),
  rest: restPort,
  models: { fast: 'fast', strong: 'strong' },
  holidays: [],
});

const evInput = {
  complaint_id: 'CMP-000001',
  customer_id: 'CUST-1',
  channel: 'EMAIL' as const,
  issue_category: 'DUPLICATE_CHARGES_FEES' as const,
  received_at: '2026-03-02T08:00:00.000Z',
  as_of: '2026-03-02T09:00:00.000Z',
  triage_marker_ids: [],
};

describe('Evidence (AGT-02): sources run with Promise.allSettled', () => {
  it('records a failed source as UNAVAILABLE and still completes', async () => {
    const r = await runEvidence(deps('down'), evInput);
    expect(r.source_status.T24).toBe('UNAVAILABLE');
    expect(r.source_status.CRM).toBe('AVAILABLE');
    expect(r.evidence_completeness).toBe(5000); // T24 0.0 + CRM 1.0 over two required sources
    expect(r.loss_candidates).toEqual([]);
  });

  it('a source that throws does not fail the agent', async () => {
    const throwing: RestPort = {
      async get(source, ...rest2) {
        if (source === 'FSC') throw new Error('boom');
        return rest.get(source, ...rest2);
      },
    };
    const r = await runEvidence(deps('ok', throwing), evInput);
    expect(r.source_status.CRM).toBe('UNAVAILABLE');
    expect(r.source_status.T24).toBe('AVAILABLE');
    expect(r.loss_candidates.map((c) => c.reference)).toEqual(['FEE-1']);
  });

  it('drops a loss reference the model invented', async () => {
    const d = { ...deps('ok'), model: fixedModel({ loss_refs: ['FEE-1', 'INVENTED-9'], deprived_of_funds: false, deprivation_days: 0, high_risk_merchant_seen: false, evidence_summary: 'x' }) };
    const r = await runEvidence(d, evInput);
    expect(r.loss_candidates.map((c) => c.reference)).toEqual(['FEE-1']);
  });
});

describe('Draft (AGT-04) cannot alter amounts', () => {
  const draftInput = {
    complaint_id: 'CMP-000001',
    outcome: 'UPHELD' as const,
    decision: { direct_loss: '35.00', di_amount: '25.00', interest_amount: '0.00', total_redress: '60.00' },
    vulnerable: false,
    has_vuln_12: false,
    marker_ids: [] as string[],
    as_of: '2026-03-02T09:00:00.000Z',
    src_due_at: '2026-03-05T17:30:00.000Z',
  };
  const prose = { subject: 'Your complaint', opening: 'Thank you.', outcome_statement: 'We have upheld your complaint.', support_paragraph: null, closing: 'Yours sincerely' };

  it('the letter carries exactly the decision figures and the FOS paragraph', async () => {
    const r = await runDraft({ ...deps('ok'), model: fixedModel(prose) }, draftInput);
    expect(r.body).toContain('direct loss £35.00, distress and inconvenience £25.00, interest £0.00, total £60.00');
    expect(r.body).toContain(FOS_PARAGRAPH);
    expect(r.checklist.mandatory_failure).toBe(false);
    expect(r.letter_type).toBe('SRC');
  });

  it('every letter carries the AI-use disclosure and the right to a person review, inserted by code', async () => {
    const r = await runDraft({ ...deps('ok'), model: fixedModel(prose) }, draftInput);
    expect(r.body).toContain(AI_TRANSPARENCY_PARAGRAPH);
    expect(AI_TRANSPARENCY_PARAGRAPH).toMatch(/automated tools/);
    expect(AI_TRANSPARENCY_PARAGRAPH).toMatch(/member of our team/);
    expect(r.body.indexOf(AI_TRANSPARENCY_PARAGRAPH)).toBeGreaterThan(r.body.indexOf(FOS_PARAGRAPH));
    expect(r.checklist.checks.every((k) => k.passed)).toBe(true);
  });

  it('the disclosure also passes the vulnerability and privacy checks on a vulnerable letter', async () => {
    const support = 'We are sorry to hear about your situation. You can contact us by phone, by post or in a branch, whichever you prefer.';
    const r = await runDraft(
      { ...deps('ok'), model: fixedModel({ ...prose, support_paragraph: support }) },
      { ...draftInput, vulnerable: true, marker_ids: ['VULN-12'], has_vuln_12: true },
    );
    expect(r.body).toContain(AI_TRANSPARENCY_PARAGRAPH);
    expect(r.checklist.checks.find((k) => k.check_id === 'C7')!.passed).toBe(true);
    expect(r.checklist.checks.find((k) => k.check_id === 'C8')!.passed).toBe(true);
  });

  it('a model that smuggles a different figure into prose is caught by the C3 check, never by changing the decision', async () => {
    const sneaky = { ...prose, outcome_statement: 'We will pay you £999.00 in total.' };
    const r = await runDraft({ ...deps('ok'), model: fixedModel(sneaky) }, draftInput);
    expect(r.body).toContain('total £60.00');
    expect(r.checklist.checks.find((k) => k.check_id === 'C3')!.passed).toBe(false);
    expect(r.checklist.mandatory_failure).toBe(true);
  });

  it('is FINAL_RESPONSE once the SRC due time has passed', async () => {
    const r = await runDraft({ ...deps('ok'), model: fixedModel(prose) }, { ...draftInput, as_of: '2026-03-05T17:31:00.000Z' });
    expect(r.letter_type).toBe('FINAL_RESPONSE');
  });

  it('assembleBody inserts a zero-redress letter without a redress line', () => {
    const body = assembleBody({ ...draftInput, decision: { direct_loss: '0.00', di_amount: '0.00', interest_amount: '0.00', total_redress: '0.00' } }, 'FINAL_RESPONSE', prose);
    expect(body).not.toContain('Redress:');
  });
});
