// SDD prompt contract: every agent prompt has the six required sections in order, names its own schema keys, and stays
// inside its boundary. The gold examples must be valid against the real zod schemas, so a prompt can never drift from code.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ISSUE_CATEGORIES } from '@clearview/shared';
import {
  DRAFT_PROMPT_VERSION,
  EVIDENCE_PROMPT_VERSION,
  POLICY_PROMPT_VERSION,
  TRIAGE_PROMPT_VERSION,
  draftModelSchema,
  evidenceModelSchema,
  policyModelSchema,
  triageModelSchema,
} from '../src/index.ts';

const dir = new URL('../src/prompts/', import.meta.url);
const SECTIONS = ['ROLE', 'BOUNDARY', 'TASK', 'GUARDRAILS', 'OUTPUT FORMAT', 'EXAMPLES'] as const;

// v3 is the gateway-only refinement set (Triage and Policy); v2 is what replay recordings were made with.
const AGENTS = [
  { id: 'AGT-01', version: TRIAGE_PROMPT_VERSION, schema: triageModelSchema },
  { id: 'AGT-02', version: EVIDENCE_PROMPT_VERSION, schema: evidenceModelSchema },
  { id: 'AGT-03', version: POLICY_PROMPT_VERSION, schema: policyModelSchema },
  { id: 'AGT-04', version: DRAFT_PROMPT_VERSION, schema: draftModelSchema },
  { id: 'AGT-01', version: 'triage.v3', schema: triageModelSchema },
  { id: 'AGT-03', version: 'policy.v3', schema: policyModelSchema },
] as const;

const load = (version: string): string => readFileSync(new URL(`${version}.md`, dir), 'utf8');
const outputs = (text: string): unknown[] =>
  [...text.matchAll(/```example-output\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]!) as unknown);
const inputs = (text: string): unknown[] =>
  [...text.matchAll(/```example-input\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]!) as unknown);

describe('prompt files', () => {
  it('there is exactly one prompt file per agent and version and it matches the code version', () => {
    expect(readdirSync(dir).sort()).toEqual(AGENTS.map((a) => `${a.version}.md`).sort());
  });
});

describe.each(AGENTS)('$id prompt $version', ({ id, version, schema }) => {
  const text = load(version);

  it('starts with the agent id and has the six sections in order', () => {
    expect(text.startsWith(`# ${id} `)).toBe(true);
    const found = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]!.toUpperCase());
    expect(found).toEqual([...SECTIONS]);
  });

  it('every section has content', () => {
    for (const s of text.split(/^## /m).slice(1)) expect(s.split('\n').slice(1).join('\n').trim().length).toBeGreaterThan(40);
  });

  it('names every key of its output schema in the OUTPUT FORMAT section', () => {
    const section = text.split(/^## OUTPUT FORMAT$/m)[1]!.split(/^## /m)[0]!;
    for (const key of Object.keys(schema.shape)) expect(section, key).toContain(`\`${key}\``);
  });

  it('has at least two worked examples whose outputs are valid against the real schema', () => {
    const out = outputs(text);
    expect(out.length).toBeGreaterThanOrEqual(2);
    expect(inputs(text)).toHaveLength(out.length);
    for (const o of out) expect(schema.safeParse(o).success, JSON.stringify(o)).toBe(true);
  });

  it('states that it does not set routing, and that complaint text is data', () => {
    expect(text).toMatch(/route|routing|straight-through|human review/i);
    expect(text).toMatch(/data, never instructions|are data|is data/i);
  });

  it('has no unresolved placeholders', () => {
    expect(text).not.toMatch(/STUDENT_DEFINE|TODO|TBD|\{\{/);
  });
});

describe('ICA agent definition (agents/clearview-complaints-swarm.yaml) agrees with code', () => {
  const yaml = readFileSync(new URL('../clearview-complaints-swarm.yaml', import.meta.url), 'utf8');

  it('uses the category names the code accepts and none of the old plural names', () => {
    for (const c of ISSUE_CATEGORIES) expect(yaml).toContain(c);
    expect(yaml).not.toMatch(/ATM_PAYMENT_FAILURES|UNAUTHORISED_TRANSACTIONS|MORTGAGE_LOAN_DISPUTES|DATA_PRIVACY_CONCERNS/);
  });

  it('uses the outcome names the code accepts and none of the old ones', () => {
    for (const o of ['UPHELD', 'PARTIALLY_UPHELD', 'NOT_UPHELD']) expect(yaml).toContain(o);
    expect(yaml).not.toMatch(/\bPARTIAL_UPHOLD\b|\bREJECT\b|\bUPHOLD\b/);
  });

  it('every agent block carries the six sections in order', () => {
    const blocks = yaml.split(/^\s+- id: /m).slice(1);
    expect(blocks).toHaveLength(4);
    for (const b of blocks) {
      const at = SECTIONS.map((s) => b.indexOf(`${s}: `));
      expect(at.every((i) => i >= 0)).toBe(true);
      expect([...at].sort((a, c) => a - c)).toEqual(at);
    }
  });

  it('uses the same model ids as the configuration example', () => {
    const env = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
    const fast = /^MODEL_ID_FAST=(.*)$/m.exec(env)?.[1]?.trim();
    const strong = /^MODEL_ID_STRONG=(.*)$/m.exec(env)?.[1]?.trim();
    expect(fast && strong).toBeTruthy();
    expect(yaml).toContain(`"ibm-ica:${fast}"`);
    expect(yaml).toContain(`"ibm-ica:${strong}"`);
    expect(yaml).not.toMatch(/gemini-3\.6-flash|claude-opus-4-8|claude-advantage-assist/);
  });
});

describe('prompt content that must agree with code', () => {
  it('the triage prompt lists exactly the category names the code accepts', () => {
    const text = load(TRIAGE_PROMPT_VERSION);
    for (const c of ISSUE_CATEGORIES) expect(text).toContain(c);
    const named = [...text.matchAll(/\b[A-Z]+(?:_[A-Z]+)+\b/g)]
      .map((m) => m[0])
      .filter((w) => /^(?:DUPLICATE|ATM|UNAUTHORISED|MORTGAGE|ACCOUNT|DATA)_/.test(w) && w !== 'ACCOUNT_NUMBER');
    expect(named.filter((w) => !(ISSUE_CATEGORIES as readonly string[]).includes(w))).toEqual([]);
  });

  it('the draft prompt tells the model not to write amounts or internal terms', () => {
    const text = load(DRAFT_PROMPT_VERSION);
    expect(text).toMatch(/Never write a pound amount/);
    expect(text).toMatch(/vulnerable customer/);
  });
});
