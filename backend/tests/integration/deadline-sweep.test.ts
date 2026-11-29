// T073: the five-minute deadline sweep, intake/step/gate evaluation and re-evaluation on each case read, with a fixed clock.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/api/server.ts';
import { signToken } from '../../src/api/auth.ts';
import { wireApi } from '../../src/api/wire.ts';
import { loadEnv } from '../../src/config/env.ts';
import { runPipeline } from '../../src/orchestrator/pipeline.ts';
import { runDeadlineSweep } from '../../src/sweep/deadline-sweep.ts';
import { startStack, type Stack } from '../helpers/stack.ts';

const ID = 'CMP-GOLD-1189'; // P2, HITL (GBP 400.00): stays non-terminal after the pipeline
const env = loadEnv({
  NODE_ENV: 'test',
  JWT_SIGNING_SECRET: 'sweep-test-signing-secret-0123456789abcdef',
  MCP_SERVICE_TOKEN: 'mcp-token-0123456789abcdef',
  MOCK_SERVICE_TOKEN: 'mock-token-0123456789abcdef',
});

let stack: Stack;
const row = async () =>
  (
    await stack.db.query<{ priority: string; deadline_alert: boolean; fca: string; status: string }>(
      `SELECT priority, deadline_alert, status, to_char(fca_final_response_due_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS fca
       FROM complaints WHERE complaint_id = $1`,
      [ID],
    )
  ).rows[0]!;
const count = async (type: string): Promise<number> => (await stack.auditReader.events(ID)).filter((e) => e.event_type === type).length;

beforeAll(async () => {
  stack = await startStack();
  await runPipeline(stack.deps, ID);
}, 90_000);
afterAll(async () => stack.close());

describe('deadline sweep', () => {
  it('a sweep before the 48 hour window changes nothing', async () => {
    const r = await runDeadlineSweep(stack.deps);
    expect(r.evaluated).toBeGreaterThan(0);
    expect(r.alerts_raised).toEqual([]);
    expect(await row()).toMatchObject({ priority: 'P2', deadline_alert: false });
  });

  it('once 47h59m remain the sweep raises DEADLINE_ALERT_RAISED once, upgrades to P1 and notifies', async () => {
    const before = await row();
    const target = Date.parse(before.fca) - (47 * 60 + 59) * 60_000;
    stack.clock.advanceMs(target - stack.clock.now().getTime());

    const upgradesBefore = await count('PRIORITY_UPGRADED'); // the pipeline itself already upgraded P3 to P2
    const first = await runDeadlineSweep(stack.deps);
    expect(first.alerts_raised).toContain(ID);
    expect(first.upgraded).toContain(ID);
    expect(await row()).toMatchObject({ priority: 'P1', deadline_alert: true });
    expect(await count('DEADLINE_ALERT_RAISED')).toBe(1);
    expect(await count('PRIORITY_UPGRADED')).toBe(upgradesBefore + 1);
    expect(
      (await stack.db.query("SELECT 1 FROM notifications WHERE complaint_id = $1 AND template = 'DEADLINE_ALERT'", [ID])).rows.length,
    ).toBeGreaterThan(0);

    const second = await runDeadlineSweep(stack.deps);
    expect(second.alerts_raised).not.toContain(ID);
    expect(await count('DEADLINE_ALERT_RAISED')).toBe(1); // raised once, not on every sweep
    expect(await stack.auditReader.verify(ID)).toMatchObject({ valid: true });
  });

  it('priority is never downgraded when the clock is wound back', async () => {
    const before = await row();
    stack.clock.advanceMs(-10 * 86_400_000);
    await runDeadlineSweep(stack.deps);
    expect((await row()).priority).toBe(before.priority);
    expect(before.priority).toBe('P1');
  });

  it('terminal cases are not re-evaluated', async () => {
    const s = await startStack();
    try {
      await runPipeline(s.deps, 'CMP-900007'); // dispatched by STP
      const r = await runDeadlineSweep(s.deps);
      expect(r.evaluated).toBe(0);
    } finally {
      await s.close();
    }
  });
});

describe('re-evaluation on case read', () => {
  it('GET /v1/complaints/{id} re-evaluates the deadline against the injectable clock (FR-032)', async () => {
    const s = await startStack();
    const api = wireApi(s.deps, s.auditReader);
    const app = await buildServer(env, api);
    try {
      await runPipeline(s.deps, ID);
      const read = async () =>
        (await app.inject({ method: 'GET', url: `/v1/complaints/${ID}`, headers: { authorization: `Bearer ${await signToken(env, 'MANAGER')}` } })).json() as {
          priority: string;
          deadline_alert: boolean;
          guardrails: string[];
        };
      const calm = await read();
      expect(calm).toMatchObject({ priority: 'P2', deadline_alert: false });
      expect(calm.guardrails).not.toContain('FCA_DEADLINE_UNDER_48H');

      const fca = (await s.db.query<{ t: string }>("SELECT to_char(fca_final_response_due_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS t FROM complaints WHERE complaint_id = $1", [ID])).rows[0]!.t;
      s.clock.advanceMs(Date.parse(fca) - (47 * 60 + 59) * 60_000 - s.clock.now().getTime());
      const alerted = await read();
      expect(alerted).toMatchObject({ priority: 'P1', deadline_alert: true });
      expect(alerted.guardrails).toContain('FCA_DEADLINE_UNDER_48H');
    } finally {
      await api.idle();
      await app.close();
      await s.close();
    }
  });

  it('evaluation also runs at intake, after each agent step and at the final gate', async () => {
    const s = await startStack();
    try {
      await runPipeline(s.deps, 'CMP-900004'); // 47h59m left from the start
      const events = (await s.auditReader.events('CMP-900004')).map((e) => e.event_type);
      const at = (t: string): number => events.indexOf(t as never);
      // The alert is raised as soon as triage has stored the case, well before the final gate.
      expect(at('DEADLINE_ALERT_RAISED')).toBeGreaterThan(-1);
      expect(at('DEADLINE_ALERT_RAISED')).toBeLessThan(at('GATE_EVALUATED'));
      expect(events.filter((t) => t === 'DEADLINE_ALERT_RAISED')).toHaveLength(1);
    } finally {
      await s.close();
    }
  });
});
