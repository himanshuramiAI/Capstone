// Sub-task 2: optional demo-only per-step pause. The pause happens after AGENT_STARTED is audited and before the agent runs, so the
// step shows RUNNING in the monitor, and the recorded latency excludes it. Default off; never applied to retries.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runPipeline } from '../../src/orchestrator/pipeline.ts';
import { startStack, type Stack } from '../helpers/stack.ts';

let stack: Stack;
beforeAll(async () => {
  stack = await startStack();
}, 60_000);
afterAll(async () => {
  await stack.close();
});

const startedCount = async (id: string): Promise<number> =>
  Number(
    (
      await stack.db.query<{ n: string }>(
        "SELECT count(*)::text AS n FROM audit_logs WHERE complaint_id = $1 AND event_type = 'AGENT_STARTED'",
        [id],
      )
    ).rows[0]!.n,
  );

describe('demo step pause', () => {
  it('pauses once per agent after AGENT_STARTED is audited, and the pause is not part of latency_ms', async () => {
    const id = 'CMP-GOLD-0412';
    let fake = 0;
    const pauses: Array<{ ms: number; started: number }> = [];
    stack.deps.monotonicMs = () => fake;
    stack.deps.sleep = async (ms: number) => {
      pauses.push({ ms, started: await startedCount(id) });
      fake += ms;
    };
    await runPipeline(stack.deps, id, { step_pause_ms: 5000 });

    expect(pauses.map((p) => p.ms)).toEqual([5000, 5000, 5000, 5000]);
    // The nth pause happens after exactly n AGENT_STARTED events were audited (audit-before-next-step).
    expect(pauses.map((p) => p.started)).toEqual([1, 2, 3, 4]);
    const lat = (
      await stack.db.query<{ latency: number }>(
        "SELECT (payload->>'latency_ms')::int AS latency FROM audit_logs WHERE complaint_id = $1 AND event_type = 'AGENT_COMPLETED' ORDER BY seq",
        [id],
      )
    ).rows.map((r) => r.latency);
    expect(lat).toHaveLength(4);
    for (const l of lat) expect(l).toBeLessThan(1000);
  });

  it('does nothing when the pause is not set or is 0', async () => {
    const pauses: number[] = [];
    stack.deps.sleep = async (ms: number) => void pauses.push(ms);
    await runPipeline(stack.deps, 'CMP-GOLD-0094');
    expect(pauses).toEqual([]);
    await runPipeline(stack.deps, 'CMP-GOLD-1189', { step_pause_ms: 0 });
    expect(pauses).toEqual([]);
  });
});
