// T047: end-to-end STP for the gold duplicate-fee case in replay mode (no network, recorded model responses).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AgentOutputInvalidError, type CompleteRequest, type ModelClient } from '@clearview/agents';
import { runPipeline } from '../../src/orchestrator/pipeline.ts';
import { startStack, type Stack } from '../helpers/stack.ts';

const ID = 'CMP-GOLD-0412';
let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 60_000);
afterAll(async () => stack.close());

const eventTypes = async (id: string) => (await stack.auditReader.events(id)).map((e) => e.event_type);
const status = async (id: string) =>
  (await stack.db.query<{ status: string; route: string; total_redress: string; approval_basis: string; priority: string }>(
    'SELECT status, route, total_redress::text, approval_basis, priority FROM complaints WHERE complaint_id = $1',
    [id],
  )).rows[0]!;

describe('STP pipeline, replay mode', () => {
  it('CMP-GOLD-0412 is dispatched straight through for GBP 60.00 with SYSTEM_STP_AUTO in under 120 s', async () => {
    const r = await runPipeline(stack.deps, ID);
    expect(r.outcome).toBe('DISPATCHED');
    expect(r.elapsed_ms).toBeLessThan(120_000);
    const row = await status(ID);
    expect(row).toMatchObject({ status: 'DISPATCHED', route: 'STP', total_redress: '60.00', approval_basis: 'SYSTEM_STP_AUTO' });
  });

  it('audit events are present in order and the chain is valid', async () => {
    const types = await eventTypes(ID);
    const order = ['COMPLAINT_RECEIVED', 'AGENT_STARTED', 'AGENT_COMPLETED', 'REDRESS_CALCULATED', 'GATE_EVALUATED', 'STP_APPROVED', 'NOTIFICATION_SENT', 'DISPATCHED'];
    let at = -1;
    for (const t of order) {
      const next = types.indexOf(t as never, at + 1);
      expect(next, `missing or out of order: ${t}`).toBeGreaterThan(at);
      at = next;
    }
    expect(types.filter((t) => t === 'AGENT_COMPLETED')).toHaveLength(4);
    expect(await stack.auditReader.verify(ID)).toMatchObject({ valid: true });
    const seqs = (await stack.auditReader.events(ID)).map((e) => e.seq);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
  });

  it('records latency_ms and model_id per agent and the index_version for Policy', async () => {
    const done = (await stack.auditReader.events(ID)).filter((e) => e.event_type === 'AGENT_COMPLETED');
    for (const e of done) {
      const p = e.payload as Record<string, unknown>;
      expect(typeof p.latency_ms).toBe('number');
      expect(typeof p.model_id).toBe('string');
    }
    const policy = done.find((e) => (e.payload as { agent_id: string }).agent_id === 'AGT-03')!;
    expect((policy.payload as { index_version: string }).index_version).toMatch(/^[0-9a-f]{64}$/);
  });

  it('audit payloads never contain raw_text or customer free text', async () => {
    const all = JSON.stringify(await stack.auditReader.events(ID));
    expect(all).not.toContain('raw_text');
    expect(all).not.toContain('Synthetic Customer');
  });

  it('a second run on a fresh stack gives the identical outcome and audit event sequence', async () => {
    const other = await startStack();
    try {
      await runPipeline(other.deps, ID);
      const a = (await stack.auditReader.events(ID)).map((e) => [e.event_type, e.actor_id]);
      const b = (await other.auditReader.events(ID)).map((e) => [e.event_type, e.actor_id]);
      expect(b).toEqual(a);
      const money = async (s: Stack) => (await s.db.query('SELECT direct_loss::text, di_amount::text, interest_amount::text, total_redress::text FROM redress_decisions')).rows;
      expect(await money(other)).toEqual(await money(stack));
    } finally {
      await other.close();
    }
  });

  it('the letter carries the FOS rights and no marker ids or confidence values', async () => {
    const l = (await stack.db.query<{ body: string }>("SELECT body FROM letters WHERE complaint_id = 'CMP-GOLD-0412'")).rows[0]!;
    expect(l.body).toContain('Financial Ombudsman Service');
    expect(l.body).not.toMatch(/VULN-\d\d/);
    expect(l.body).not.toMatch(/vulnerable customer/i);
  });
});

describe('agent timeout', () => {
  it('an agent that never answers yields HITL_PENDING with AGENT_FAILURE after exactly one retry', async () => {
    let calls = 0;
    const hang: ModelClient = {
      async complete<T>(_req: CompleteRequest<T>): Promise<never> {
        calls += 1;
        return new Promise(() => undefined);
      },
    };
    const s = await startStack({ model: hang, deps: { agentTimeoutMs: { 'AGT-01': 40 } } });
    try {
      const r = await runPipeline(s.deps, ID);
      expect(r.outcome).toBe('HITL');
      expect(r.status).toBe('HITL_PENDING');
      expect(calls).toBe(2);
      const row = (await s.db.query<{ gate_reasons: string[] }>('SELECT gate_reasons::text[] FROM complaints WHERE complaint_id = $1', [ID])).rows[0]!;
      expect(row.gate_reasons).toContain('AGENT_FAILURE');
      const review = (await s.db.query<{ status: string; reasons: string[] }>('SELECT status, reasons::text[] AS reasons FROM human_reviews WHERE complaint_id = $1', [ID])).rows[0]!;
      expect(review.status).toBe('PENDING');
      expect(review.reasons).toContain('AGENT_FAILURE');
      const failed = (await s.auditReader.events(ID)).filter((e) => e.event_type === 'AGENT_FAILED');
      expect(failed).toHaveLength(2);
      expect(await s.auditReader.verify(ID)).toMatchObject({ valid: true });
    } finally {
      await s.close();
    }
  });

  it('output that fails the schema counts as an agent failure', async () => {
    const bad: ModelClient = {
      async complete(): Promise<never> {
        throw new AgentOutputInvalidError();
      },
    };
    const s = await startStack({ model: bad });
    try {
      const r = await runPipeline(s.deps, ID);
      expect(r.status).toBe('HITL_PENDING');
    } finally {
      await s.close();
    }
  });
});
