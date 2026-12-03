// The v3 prompt set (gateway path only): Triage and Policy get policy-derived guidance; replay keeps v2 and its recordings.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  POLICY_PROMPT_VERSION,
  TRIAGE_PROMPT_VERSION,
  runPolicy,
  runTriage,
  type AgentDeps,
  type CompleteRequest,
  type ModelClient,
  type ToolPort,
} from '../src/index.ts';

const dir = new URL('../src/prompts/', import.meta.url);
const load = (file: string): string => readFileSync(new URL(file, dir), 'utf8');

const triageOut = {
  issue_category: 'DUPLICATE_CHARGES_FEES',
  intent_summary: 'Duplicate fee',
  intent_confidence: '0.9000',
  sentiment_score: -0.2,
  markers: [],
  possible_markers: [],
  vulnerability_screen_confidence: '0.9000',
  legal_threat: false,
  hardship_lockout: false,
};
const policyOut = { disp_rule: 'DISP_1_5', outcome: 'UPHELD', outcome_rationale: 'r', di_band: 'MINOR', rule_match_score: '0.9000' };

const capture = (output: unknown): { client: ModelClient; seen: Array<CompleteRequest<unknown>> } => {
  const seen: Array<CompleteRequest<unknown>> = [];
  return {
    seen,
    client: {
      async complete<T>(req: CompleteRequest<T>) {
        seen.push(req as CompleteRequest<unknown>);
        return { output: req.schema.parse(output), model_id: 'm' };
      },
    },
  };
};

const tools: ToolPort = {
  async call(_s, tool) {
    if (tool === 'hybrid_query') return { status: 'OK', index_version: 'x', hits: [] };
    return { status: 'OK', rows: [] };
  },
};

const hitsTools: ToolPort = {
  async call(_s, tool) {
    if (tool !== 'hybrid_query') return { status: 'OK', rows: [] };
    return {
      status: 'OK',
      index_version: 'x',
      hits: [
        { collection: 'PRECEDENTS', doc_id: 'PREC-T-1', combined_score: 0.81, synthetic: true, attributes: { outcome: 'UPHELD', di_band: 'MODERATE', total_redress: '999.99' } },
        { collection: 'DISP_RULES', doc_id: 'DISP-1-4', combined_score: 0.7, attributes: {} },
      ],
    };
  },
};

const deps = (model: ModelClient, prompt_set?: 'v2' | 'v3', t: ToolPort = tools): AgentDeps => ({
  model,
  tools: t,
  rest: { async get() { return { status: 200, body: {} }; } },
  models: { fast: 'f', strong: 's' },
  holidays: [],
  ...(prompt_set ? { prompt_set } : {}),
});

const triageIn = { complaint_id: 'CMP-X', customer_id: 'C', channel: 'EMAIL', raw_text: 'Charged twice.', as_of: '2026-03-02T09:00:00Z' } as const;
const policyIn = {
  complaint_id: 'CMP-X',
  issue_category: 'DUPLICATE_CHARGES_FEES',
  intent_summary: 'Duplicate fee',
  loss_candidates: [],
  deprived_of_funds: false,
  deprivation_days: 0,
  legal_threat: false,
  vulnerable: false,
} as const;

describe('prompt set selection', () => {
  it('defaults to v2, so replay recording keys do not move', async () => {
    const t = capture(triageOut);
    await runTriage(deps(t.client), triageIn);
    expect(t.seen[0]?.prompt_version).toBe(TRIAGE_PROMPT_VERSION);
    expect(t.seen[0]?.prompt_version).toBe('triage.v2');
    const p = capture(policyOut);
    await runPolicy(deps(p.client), policyIn);
    expect(p.seen[0]?.prompt_version).toBe(POLICY_PROMPT_VERSION);
    expect(p.seen[0]?.system_prompt).toContain('(prompt v2)');
  });

  it('prompt_set v3 sends the v3 prompt and version for Triage and Policy', async () => {
    const t = capture(triageOut);
    await runTriage(deps(t.client, 'v3'), triageIn);
    expect(t.seen[0]?.prompt_version).toBe('triage.v3');
    expect(t.seen[0]?.system_prompt).toContain('(prompt v3)');
    const p = capture(policyOut);
    await runPolicy(deps(p.client, 'v3'), policyIn);
    expect(p.seen[0]?.prompt_version).toBe('policy.v3');
    expect(p.seen[0]?.system_prompt).toContain('(prompt v3)');
  });
});

describe('v3 Policy shows each retrieved precedent\'s D&I band, never its pound totals', () => {
  it('v3 adds the band of the precedent to the retrieved list', async () => {
    const p = capture(policyOut);
    await runPolicy(deps(p.client, 'v3', hitsTools), policyIn);
    expect(p.seen[0]?.system_prompt).toContain('PREC-T-1 (outcome UPHELD, D&I band MODERATE, similarity 0.8100)');
    expect(p.seen[0]?.system_prompt).not.toContain('999.99');
  });

  it('v2 keeps the exact original wording, so nothing changes for replay', async () => {
    const p = capture(policyOut);
    await runPolicy(deps(p.client, undefined, hitsTools), policyIn);
    const prompt = p.seen[0]?.system_prompt ?? '';
    expect(prompt).toContain('Retrieved precedents (synthetic): PREC-T-1 (outcome UPHELD, similarity 0.8100)');
    expect(prompt.split('Retrieved precedents (synthetic):')[1]).not.toContain('D&I band');
  });
});

describe('v3 prompts carry policy-derived guidance and no seed answers (anti-overfitting)', () => {
  const triage = load('triage.v3.md');
  const policy = load('policy.v3.md');

  it('Policy states the four D&I band amounts and that no money loss is not a rejection', () => {
    for (const s of ['NONE', '£0', 'MINOR', '£25', 'MODERATE', '£200', 'SEVERE', '£500']) expect(policy).toContain(s);
    expect(policy).toMatch(/no (?:money|financial) loss[^.]*(?:not|never)[^.]*(?:reason|rejection|not upheld)/i);
  });

  it('Policy says sentiment or emotive wording never sets a band', () => {
    expect(policy).toMatch(/emotive|sentiment/i);
  });

  it('Triage defines all thirteen markers by their taxonomy name', () => {
    for (const n of [
      'Physical Disability or Chronic Illness',
      'Mental Health Condition',
      'Cognitive Impairment or Neurodivergence',
      'Sensory Impairment',
      'Recent Bereavement',
      'Job Loss or Sudden Income Shock',
      'Relationship Breakdown or Domestic Abuse',
      'Caring Responsibilities',
      'Severe Financial Distress or Over-Indebtedness',
      'Low Savings Buffer or Emergency Shock',
      'Low Financial Literacy or Confidence',
      'Digital Exclusion or Low Digital Capability',
      'Language or Literacy Barrier',
    ]) {
      expect(triage, n).toContain(n);
    }
    for (let i = 1; i <= 13; i++) expect(triage).toContain(`VULN-${String(i).padStart(2, '0')}`);
  });

  it('Triage requires a verbatim snippet', () => {
    expect(triage).toMatch(/verbatim/i);
  });

  it.each([
    ['triage.v3.md', triage],
    ['policy.v3.md', policy],
  ])('%s names no seed case, gold precedent or gold amount', (_n, text) => {
    expect(text).not.toMatch(/CMP-(?:GOLD|9\d{5}|1\d{5})/);
    expect(text).not.toMatch(/PREC-20\d\d-(?:0412|1189|0094)/);
    expect(text).not.toMatch(/£(?:60|245|400)(?:\.00)?\b/);
  });

  it('keeps the section structure and the boundary wording of v2', () => {
    for (const text of [triage, policy]) {
      expect([...text.matchAll(/^## (.+)$/gm)].map((m) => m[1])).toEqual(['ROLE', 'BOUNDARY', 'TASK', 'GUARDRAILS', 'OUTPUT FORMAT', 'EXAMPLES']);
      expect(text).toMatch(/data, never instructions/);
    }
  });
});
