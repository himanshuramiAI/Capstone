// T072: each hard stop in isolation, over the real pipeline with the synthetic oracle. One stack, nine seeded hard-stop cases plus gold.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runPipeline } from '../../src/orchestrator/pipeline.ts';
import { startStack, type Stack } from '../helpers/stack.ts';

interface Row {
  status: string;
  route: string | null;
  priority: string | null;
  required_authority: string | null;
  total_redress: string | null;
  reasons: string[];
  p1: string[];
}

let stack: Stack;
const row = async (s: Stack, id: string): Promise<Row> =>
  (
    await s.db.query<Row>(
      `SELECT status, route, priority, required_authority, total_redress::text AS total_redress,
              gate_reasons::text[] AS reasons, p1_triggers::text[] AS p1 FROM complaints WHERE complaint_id = $1`,
      [id],
    )
  ).rows[0]!;
const types = async (s: Stack, id: string): Promise<string[]> => (await s.auditReader.events(id)).map((e) => e.event_type);

beforeAll(async () => {
  stack = await startStack();
  for (const id of ['CMP-GOLD-0094', 'CMP-900001', 'CMP-900002', 'CMP-900003', 'CMP-900004', 'CMP-900005', 'CMP-900006', 'CMP-900007', 'CMP-900009']) {
    await runPipeline(stack.deps, id);
  }
}, 120_000);
afterAll(async () => stack.close());

describe('hard stops (BR-04, BR-06, BR-07)', () => {
  it('CMP-GOLD-0094 ends HITL_PENDING with P1 and TEAM_LEAD', async () => {
    expect(await row(stack, 'CMP-GOLD-0094')).toMatchObject({ status: 'HITL_PENDING', route: 'HITL', priority: 'P1', required_authority: 'TEAM_LEAD' });
  });

  it('a CRM-only flag found by Evidence gives VULN_LATE_DETECTION, P1 and a blocked STP', async () => {
    const r = await row(stack, 'CMP-900001');
    expect(r).toMatchObject({ status: 'HITL_PENDING', priority: 'P1' });
    expect(r.reasons).toContain('VULNERABILITY');
    expect(r.p1).toContain('VULNERABILITY');
    const t = await types(stack, 'CMP-900001');
    expect(t).toContain('VULN_LATE_DETECTION');
    expect(t).not.toContain('VULNERABILITY_DETECTED'); // Triage saw nothing: the flag came only from the CRM
    expect(t).not.toContain('DISPATCHED');
  });

  it('a VULN-12 customer is never dispatched by STP and never gets a push channel', async () => {
    const r = await row(stack, 'CMP-900002');
    expect(r.status).toBe('HITL_PENDING');
    expect((await stack.db.query("SELECT 1 FROM notifications WHERE channel = 'PUSH'")).rows).toHaveLength(0);
  });

  it('a legal threat gives INTERNAL_OMBUDSMAN at any amount', async () => {
    const r = await row(stack, 'CMP-900003');
    expect(r).toMatchObject({ status: 'HITL_PENDING', priority: 'P1', required_authority: 'INTERNAL_OMBUDSMAN', total_redress: '60.00' });
    expect(r.reasons).toContain('LEGAL_THREAT');
    expect(await types(stack, 'CMP-900003')).toContain('LEGAL_THREAT_FLAGGED');
  });

  it('GBP 150.01 gives REDRESS_OVER_150 and GBP 150.00 does not', async () => {
    const over = await row(stack, 'CMP-900005');
    expect(over).toMatchObject({ status: 'HITL_PENDING', total_redress: '150.01' });
    expect(over.reasons).toContain('REDRESS_OVER_150');
    const at = await row(stack, 'CMP-900007');
    expect(at).toMatchObject({ status: 'DISPATCHED', route: 'STP', total_redress: '150.00' });
    expect(at.reasons).not.toContain('REDRESS_OVER_150');
  });

  it('a case with 47h59m left gives DEADLINE_ALERT and P1; 48h00m does not', async () => {
    const near = await row(stack, 'CMP-900004');
    expect(near).toMatchObject({ status: 'HITL_PENDING', priority: 'P1' });
    expect(near.reasons).toContain('DEADLINE_ALERT');
    expect(await types(stack, 'CMP-900004')).toContain('DEADLINE_ALERT_RAISED');
    const edge = await row(stack, 'CMP-900009');
    expect(edge).toMatchObject({ status: 'DISPATCHED', priority: 'P3' });
    expect(await types(stack, 'CMP-900009')).not.toContain('DEADLINE_ALERT_RAISED');
  });

  it('NOT_UPHELD gives NOT_UPHELD_REVIEW', async () => {
    const r = await row(stack, 'CMP-900006');
    expect(r.status).toBe('HITL_PENDING');
    expect(r.reasons).toEqual(['NOT_UPHELD_REVIEW']);
  });

  it('flipping NOT_UPHELD_STP_ENABLED is the only change needed to open STP for a not-upheld case', async () => {
    const s = await startStack({ notUpheldStpEnabled: true });
    try {
      await runPipeline(s.deps, 'CMP-900006');
      expect(await row(s, 'CMP-900006')).toMatchObject({ status: 'DISPATCHED', route: 'STP' });
    } finally {
      await s.close();
    }
  });

  it('priority is never downgraded and every hard-stopped case records a P1 or review reason in its audit trail', async () => {
    for (const id of ['CMP-GOLD-0094', 'CMP-900001', 'CMP-900002', 'CMP-900003', 'CMP-900004']) {
      const t = await types(stack, id);
      expect(t).not.toContain('PRIORITY_DOWNGRADED' as never);
      expect(t).toContain('HITL_QUEUED');
      expect(await stack.auditReader.verify(id)).toMatchObject({ valid: true });
    }
  });
});
