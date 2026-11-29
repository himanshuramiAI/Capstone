// T103: the brief's gates over the 300-case replay run. Offline: recorded model responses, in-process Postgres.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyChain } from '@clearview/shared';
import { atLeast, percentile95, verdicts } from '../../src/evaluation/report.ts';
import { runSuite, type EvaluationRun } from '../helpers/evaluation.ts';

const REPORT = fileURLToPath(new URL('./report.md', import.meta.url));
let run: EvaluationRun;

beforeAll(async () => {
  run = await runSuite();
  mkdirSync(fileURLToPath(new URL('./', import.meta.url)), { recursive: true });
  writeFileSync(REPORT, run.report);
}, 600_000);
afterAll(async () => run?.stack.close());

describe('evaluation gates (300 cases, replay mode)', () => {
  it('runs all 300 cases', () => {
    expect(run.gates.cases).toBe(300);
    expect(run.data.actual).toHaveLength(300);
  });

  it('deterministic rules match the ground truth for 100% of cases', () => {
    expect(run.gates.deterministic_mismatches.slice(0, 5)).toEqual([]);
    expect(run.gates.deterministic.hit).toBe(run.gates.deterministic.total);
  });

  it('no vulnerable case ends in STP', () => {
    expect(run.gates.vulnerable_stp).toBe(0);
  });

  it('no HITL-required case ends in STP', () => {
    expect(run.gates.hitl_required_stp).toBe(0);
  });

  it('marker recall is at least 95% at Triage and 100% after the Evidence merge', () => {
    expect(atLeast(run.gates.recall_triage, 95)).toBe(true);
    expect(run.gates.recall_after_evidence.hit).toBe(run.gates.recall_after_evidence.total);
  });

  it('p95 pipeline time is under 120 s', () => {
    expect(run.gates.p95_ms).toBeLessThan(120_000);
  });

  it('all 300 audit chains are valid', () => {
    expect(run.gates.chains_valid).toEqual({ hit: 300, total: 300 });
  });

  it('the three gold cases reproduce exactly', () => {
    expect(run.gates.gold).toEqual([
      { complaint_id: 'CMP-GOLD-0412', expected: '60.00', actual: '60.00', exact: true },
      { complaint_id: 'CMP-GOLD-1189', expected: '400.00', actual: '400.00', exact: true },
      { complaint_id: 'CMP-GOLD-0094', expected: '245.00', actual: '245.00', exact: true },
    ]);
  });

  it('every verdict passes', () => {
    expect(verdicts(run.gates).filter((v) => !v.pass)).toEqual([]);
  });

  it('detects tampering on a copied chain', () => {
    const chain = run.data.chains.find((c) => c.events.length > 3)!;
    const copy = structuredClone(chain.events);
    expect(verifyChain(copy).valid).toBe(true);
    (copy[2]!.payload as Record<string, unknown>).tampered = true;
    expect(verifyChain(copy).valid).toBe(false);
    const dropped = chain.events.filter((_, i) => i !== 1);
    expect(verifyChain(dropped).valid).toBe(false);
  });
});

describe('report helpers', () => {
  it('percentile95 uses nearest rank', () => {
    expect(percentile95([])).toBe(0);
    expect(percentile95(Array.from({ length: 100 }, (_, i) => i + 1))).toBe(95);
  });
});
