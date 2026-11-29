// T118: audit-failure recovery (constitution III; spec edge case "audit trail cannot be written").
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuditPort } from '../../src/mcp/audit-logger/server.ts';
import { recoverAuditFailures, runPipeline } from '../../src/orchestrator/pipeline.ts';
import { startStack, type Stack } from '../helpers/stack.ts';

const ID = 'CMP-GOLD-0412';

/** Lets the first `allow` appends through, then fails every append until `heal()` is called. */
const flaky = (allow: number) => {
  let seen = 0;
  let healed = false;
  return {
    heal: () => {
      healed = true;
    },
    wrap: (inner: AuditPort): AuditPort => ({
      verify: (id) => inner.verify(id),
      append: async (input) => {
        if (!healed) {
          seen += 1;
          if (seen > allow) throw new Error('audit unavailable');
        }
        return inner.append(input);
      },
    }),
  };
};

describe('audit failure recovery', () => {
  let stack: Stack;
  let f: ReturnType<typeof flaky>;

  beforeAll(async () => {
    // COMPLAINT_RECEIVED, AGENT_STARTED and the Triage AGENT_COMPLETED are recorded; the next append (PRIORITY_ASSIGNED) fails.
    f = flaky(3);
    stack = await startStack({ wrapAudit: f.wrap });
  }, 60_000);
  afterAll(async () => stack.close());

  const row = async () =>
    (await stack.db.query<{ status: string; route: string | null; reasons: string[]; priority: string | null }>(
      `SELECT status, route, gate_reasons::text[] AS reasons, priority FROM complaints WHERE complaint_id = $1`,
      [ID],
    )).rows[0]!;

  it('stops at the failed event: the next step does not start and nothing is persisted past it', async () => {
    const r = await runPipeline(stack.deps, ID);
    expect(r.outcome).toBe('PARKED');
    const c = await row();
    expect(c.status).toBe('TRIAGED'); // Triage was audited, so it is persisted; nothing after it is
    expect(c.priority).toBeNull(); // PRIORITY_ASSIGNED failed, so the priority was not written
    expect(c.route).toBeNull();
    expect(c.reasons).toEqual(['AUDIT_FAILURE']); // the durable pending marker
    expect((await stack.db.query('SELECT 1 FROM evidence_records WHERE complaint_id = $1', [ID])).rows).toHaveLength(0);
    expect((await stack.db.query('SELECT 1 FROM redress_decisions WHERE complaint_id = $1', [ID])).rows).toHaveLength(0);
    expect((await stack.db.query('SELECT 1 FROM letters WHERE complaint_id = $1', [ID])).rows).toHaveLength(0);
    expect((await stack.db.query('SELECT 1 FROM notifications')).rows).toHaveLength(0);
  });

  it('while the log is down no review is created and the case is never dispatched', async () => {
    expect((await stack.db.query('SELECT 1 FROM human_reviews WHERE complaint_id = $1', [ID])).rows).toHaveLength(0);
    expect((await row()).status).not.toBe('DISPATCHED');
  });

  it('after MCP-T04 recovers the case moves to HITL_PENDING with a human_reviews row for AUDIT_FAILURE', async () => {
    f.heal();
    const recovered = await recoverAuditFailures(stack.deps);
    expect(recovered).toEqual([ID]);
    const c = await row();
    expect(c.status).toBe('HITL_PENDING');
    expect(c.route).toBe('HITL');
    expect(c.reasons).toContain('AUDIT_FAILURE');
    expect(c.priority).not.toBeNull();
    const review = (await stack.db.query<{ status: string; reasons: string[] }>('SELECT status, reasons::text[] AS reasons FROM human_reviews WHERE complaint_id = $1', [ID])).rows;
    expect(review).toHaveLength(1);
    expect(review[0]!.status).toBe('PENDING');
    expect(review[0]!.reasons).toContain('AUDIT_FAILURE');
  });

  it('the recovery appends a gap-free seq with an unbroken chain and no automatic dispatch', async () => {
    const events = await stack.auditReader.events(ID);
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
    expect(await stack.auditReader.verify(ID)).toMatchObject({ valid: true });
    const types = events.map((e) => e.event_type);
    expect(types).toContain('HITL_QUEUED');
    expect(types).not.toContain('DISPATCHED');
    expect((await stack.db.query('SELECT 1 FROM notifications')).rows).toHaveLength(0);
  });

  it('a log that stays down past the 120 s budget gives the same outcome: parked, then HITL on recovery', async () => {
    let t = 0;
    const g = flaky(0);
    const s = await startStack({ wrapAudit: g.wrap, deps: { monotonicMs: () => (t += 60_000), totalBudgetMs: 120_000 } });
    try {
      const r = await runPipeline(s.deps, ID);
      expect(r.outcome).toBe('PARKED');
      g.heal();
      expect(await recoverAuditFailures(s.deps)).toEqual([ID]);
      const c = (await s.db.query<{ status: string }>('SELECT status FROM complaints WHERE complaint_id = $1', [ID])).rows[0]!;
      expect(c.status).toBe('HITL_PENDING');
      expect((await s.db.query('SELECT 1 FROM notifications')).rows).toHaveLength(0);
    } finally {
      await s.close();
    }
  });
});
