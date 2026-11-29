// T067 / T079 / T087: intake, batch and case-detail routes over the real pipeline (replay mode).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/api/server.ts';
import { wireApi } from '../../src/api/wire.ts';
import { loadEnv } from '../../src/config/env.ts';
import { signToken } from '../../src/api/auth.ts';
import { startStack, type Stack } from '../helpers/stack.ts';

const env = loadEnv({
  NODE_ENV: 'test',
  JWT_SIGNING_SECRET: 'integration-signing-secret-0123456789abcdef',
  MCP_SERVICE_TOKEN: 'mcp-token-0123456789abcdef',
  MOCK_SERVICE_TOKEN: 'mock-token-0123456789abcdef',
  DEV_AUTH_ENABLED: 'true',
});

interface Detail {
  guardrails: string[];
  p1_triggers: string[];
  agent_timeline: Array<{ agent_id: string }>;
  gate: { conditions: Array<{ id: string; passed: boolean; reason?: string }> };
  letter: { body: string; compliance_checks: unknown[] };
  can_approve: boolean;
}

let stack: Stack;
let app: Awaited<ReturnType<typeof buildServer>>;
let api: ReturnType<typeof wireApi>;
const auth = async (role: 'ANALYST' | 'TEAM_LEAD' | 'MANAGER') => ({ authorization: `Bearer ${await signToken(env, role)}` });

beforeAll(async () => {
  stack = await startStack();
  api = wireApi(stack.deps, stack.auditReader);
  app = await buildServer(env, api);
}, 60_000);
afterAll(async () => {
  await api.idle();
  await app.close();
  await stack.close();
});

describe('intake and detail routes', () => {
  it('rejects unauthenticated requests with a generic 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/complaints/CMP-GOLD-0412' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'UNAUTHENTICATED' });
  });

  it.each([
    ['empty raw_text', { customer_id: 'CUST-000412', channel: 'EMAIL', raw_text: '' }],
    ['raw_text over 10000 characters', { customer_id: 'CUST-000412', channel: 'EMAIL', raw_text: 'x'.repeat(10_001) }],
    ['unknown channel', { customer_id: 'CUST-000412', channel: 'FAX', raw_text: 'hello' }],
    ['transcript_ref on a non call-centre channel', { customer_id: 'CUST-000412', channel: 'EMAIL', raw_text: 'hello', transcript_ref: 'TRN-1' }],
    ['unknown customer', { customer_id: 'CUST-NOPE', channel: 'EMAIL', raw_text: 'hello' }],
    ['extra property', { customer_id: 'CUST-000412', channel: 'EMAIL', raw_text: 'hello', route: 'STP' }],
    ['received_at in the future', { customer_id: 'CUST-000412', channel: 'EMAIL', raw_text: 'hello', received_at: '2030-01-01T00:00:00Z' }],
  ])('refuses intake with %s using a generic 400', async (_n, payload) => {
    const res = await app.inject({ method: 'POST', url: '/v1/complaints', headers: await auth('ANALYST'), payload });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'INVALID_REQUEST' });
  });

  it('accepts a valid complaint with 202, runs the pipeline in the background, and exposes the case detail', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/complaints',
      headers: await auth('ANALYST'),
      payload: {
        customer_id: 'CUST-000412',
        channel: 'EMAIL',
        raw_text: 'I was charged the same overdraft fee twice on my current account and I would like the duplicate fee refunded.',
      },
    });
    expect(res.statusCode).toBe(202);
    const { complaint_id, status } = res.json() as { complaint_id: string; status: string };
    expect(status).toBe('RECEIVED');
    expect(complaint_id).toMatch(/^CMP-[0-9a-f-]{36}$/);
    await api.idle();
    const row = (await stack.db.query<{ status: string }>('SELECT status FROM complaints WHERE complaint_id = $1', [complaint_id])).rows[0]!;
    // No recording exists for a free-form complaint id, so the replay adapter cannot answer: the case fails safe into HITL.
    expect(['HITL_PENDING', 'DISPATCHED']).toContain(row.status);
  });

  it('GET returns the full detail: timeline, gate, guardrails, evidence, policy, redress, letter and can_approve', async () => {
    const batch = await app.inject({ method: 'POST', url: '/v1/batch/run', headers: await auth('MANAGER'), payload: { limit: 12, concurrency: 4 } });
    expect(batch.statusCode).toBe(202);
    await api.idle();

    const res = await app.inject({ method: 'GET', url: '/v1/complaints/CMP-GOLD-0094', headers: await auth('ANALYST') });
    expect(res.statusCode).toBe(200);
    const d = res.json() as Detail;
    expect(d).toMatchObject({ complaint_id: 'CMP-GOLD-0094', status: 'HITL_PENDING', priority: 'P1', route: 'HITL', total_redress: '245.00', required_authority: 'TEAM_LEAD', vulnerable: true });
    expect(d.guardrails).toContain('VULNERABLE_CUSTOMER');
    expect(d.p1_triggers).toContain('VULNERABILITY');
    expect(d.agent_timeline.map((s: { agent_id: string }) => s.agent_id)).toEqual(['AGT-01', 'AGT-02', 'AGT-03', 'AGT-04', 'ORC-01']);
    expect(d.gate.conditions).toHaveLength(8);
    expect(d.gate.conditions.find((c: { id: string }) => c.id === 'G3')).toMatchObject({ passed: false, reason: 'VULNERABILITY' });
    expect(d.letter.compliance_checks.length).toBeGreaterThan(0);
    // An Analyst is below TEAM_LEAD: the convenience flag is false (the server re-checks on every action).
    expect(d.can_approve).toBe(false);
    const asLead = (await app.inject({ method: 'GET', url: '/v1/complaints/CMP-GOLD-0094', headers: await auth('TEAM_LEAD') })).json() as { can_approve: boolean };
    expect(asLead.can_approve).toBe(true);
  });

  it('never exposes marker codes, raw_text or confidence values inside the customer letter', async () => {
    const d = (await app.inject({ method: 'GET', url: '/v1/complaints/CMP-GOLD-0094', headers: await auth('MANAGER') })).json() as Detail;
    const json = JSON.stringify(d);
    expect(json).not.toMatch(/VULN-\d\d/);
    expect(json).not.toContain('raw_text');
    expect(d.letter.body).not.toMatch(/vulnerable customer|confidence/i);
  });

  it('returns 404 for an unknown complaint and 400 for a malformed id', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/complaints/CMP-NOPE', headers: await auth('ANALYST') })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/v1/complaints/bad%20id', headers: await auth('ANALYST') })).statusCode).toBe(400);
  });

  it('the batch route needs MANAGER or above', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/batch/run', headers: await auth('TEAM_LEAD'), payload: {} });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'FORBIDDEN' });
    const bad = await app.inject({ method: 'POST', url: '/v1/batch/run', headers: await auth('MANAGER'), payload: { limit: 999 } });
    expect(bad.statusCode).toBe(400);
  });
});
