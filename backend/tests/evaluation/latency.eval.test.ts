// T114 (SC-001): 95% of the 300 cases finish under 120 s with the synthetic oracle and simulated mock bank latency.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSuite, type EvaluationRun } from '../helpers/evaluation.ts';

let run: EvaluationRun;

beforeAll(async () => {
  run = await runSuite({ mockLatencyMs: { min: 20, max: 120 }, concurrency: 8 });
}, 600_000);
afterAll(async () => run?.stack.close());

describe('pipeline latency with simulated mock latency (SC-001)', () => {
  it('at least 95% of the 300 cases finish under 120 s', () => {
    const under = run.data.timings.filter((t) => t.elapsed_ms < 120_000).length;
    expect(run.data.timings).toHaveLength(300);
    expect(under * 100).toBeGreaterThanOrEqual(300 * 95);
    expect(run.gates.p95_ms).toBeLessThan(120_000);
  });

  it('the simulated latency is actually applied', () => {
    const slowest = Math.max(...run.data.timings.map((t) => t.elapsed_ms));
    expect(slowest).toBeGreaterThan(20);
  });
});
