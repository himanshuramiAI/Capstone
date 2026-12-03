// T081: reviewer routes against contracts/backend-api.openapi.yaml (status codes, bodies and generic errors), synthetic oracle model.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signToken } from '../../src/api/auth.ts';
import { buildServer } from '../../src/api/server.ts';
import { wireApi } from '../../src/api/wire.ts';
import { loadEnv } from '../../src/config/env.ts';
import { runPipeline } from '../../src/orchestrator/pipeline.ts';
import { RetriageAwareModel } from '../helpers/retriage-model.ts';
import { startStack, type Stack } from '../helpers/stack.ts';

const env = loadEnv({
  NODE_ENV: 'test',
  JWT_SIGNING_SECRET: 'integration-signing-secret-0123456789abcdef',
  MCP_SERVICE_TOKEN: 'mcp-token-0123456789abcdef',
  MOCK_SERVICE_TOKEN: 'mock-token-0123456789abcdef',
  DEV_AUTH_ENABLED: 'true',
});

type Role = 'ANALYST' | 'TEAM_LEAD' | 'MANAGER' | 'INTERNAL_OMBUDSMAN';
const NOTE = 'Goodwill adjustment agreed after review of the evidence.';

let stack: Stack;
let app: Awaited<ReturnType<typeof buildServer>>;
let api: ReturnType<typeof wireApi>;
const as = async (role: Role) => ({ authorization: `Bearer ${await signToken(env, role)}` });
const post = async (role: Role, url: string, payload: unknown, method: 'POST' | 'PUT' = 'POST') =>
  app.inject({ method, url, headers: await as(role), payload: payload as object });
const row = async (id: string) =>
  (await stack.db.query<{ status: string; retriage_count: number; approval_basis: string | null }>(
    'SELECT status, retriage_count, approval_basis FROM complaints WHERE complaint_id = $1',
    [id],
  )).rows[0]!;

beforeAll(async () => {
  stack = await startStack({ model: new RetriageAwareModel() });
  api = wireApi(stack.deps, stack.auditReader);
  app = await buildServer(env, api);
  for (const id of ['CMP-GOLD-0094', 'CMP-900001', 'CMP-900003', 'CMP-900004', 'CMP-900005']) await runPipeline(stack.deps, id);
}, 180_000);
afterAll(async () => {
  await api.idle();
  await app.close();
  await stack.close();
});

describe('authentication and authority (403 carries required_authority)', () => {
  it('rejects an unauthenticated call with a generic 401', async () => {
    const r = await app.inject({ method: 'POST', url: '/v1/reviews/CMP-GOLD-0094/approve' });
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual({ error: 'UNAUTHENTICATED' });
  });

  it('an Analyst approving the TEAM_LEAD case gets 403 INSUFFICIENT_AUTHORITY, a REFUSED row and an audit event', async () => {
    const r = await post('ANALYST', '/v1/reviews/CMP-GOLD-0094/approve', {});
    expect(r.statusCode).toBe(403);
    expect(r.json()).toEqual({ error: 'INSUFFICIENT_AUTHORITY', required_authority: 'TEAM_LEAD' });
    expect((await row('CMP-GOLD-0094')).status).toBe('HITL_PENDING');
    const refused = await stack.db.query<{ note: string }>(
      `SELECT a.note FROM review_actions a JOIN human_reviews r USING (review_id) WHERE r.complaint_id = 'CMP-GOLD-0094' AND a.action_type = 'REFUSED'`,
    );
    expect(refused.rows).toHaveLength(1);
    const events = await stack.auditReader.events('CMP-GOLD-0094');
    expect(events.some((e) => (e.payload as { action?: string }).action === 'REFUSED')).toBe(true);
  });

  it('a Team Lead is refused on a legal-threat case that needs INTERNAL_OMBUDSMAN', async () => {
    const r = await post('TEAM_LEAD', '/v1/reviews/CMP-900003/approve', {});
    expect(r.statusCode).toBe(403);
    expect(r.json()).toEqual({ error: 'INSUFFICIENT_AUTHORITY', required_authority: 'INTERNAL_OMBUDSMAN' });
  });
});

describe('override and preview', () => {
  it.each([
    ['a note of 10 characters', { di_band: 'MINOR', direct_loss: '30.00', justification_note: 'too short!' }],
    ['an unknown di_band', { di_band: 'HUGE', direct_loss: '30.00', justification_note: NOTE }],
    ['a malformed amount', { di_band: 'MINOR', direct_loss: '30.5', justification_note: NOTE }],
    ['an extra property', { di_band: 'MINOR', direct_loss: '30.00', justification_note: NOTE, route: 'STP' }],
    ['a missing note', { di_band: 'MINOR', direct_loss: '30.00' }],
  ])('refuses an override with %s using 400 and changes nothing', async (_n, payload) => {
    const r = await post('MANAGER', '/v1/reviews/CMP-900005/override', payload);
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'INVALID_REQUEST' });
    expect((await stack.db.query('SELECT 1 FROM redress_decisions WHERE complaint_id = $1', ['CMP-900005'])).rows).toHaveLength(1);
  });

  it('preview returns the total and required authority without persisting', async () => {
    const r = await post('TEAM_LEAD', '/v1/reviews/CMP-900005/override/preview', { di_band: 'SEVERE', direct_loss: '1500.00' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ total_redress: '2000.00', required_authority: 'INTERNAL_OMBUDSMAN' });
    expect((await stack.db.query('SELECT 1 FROM redress_decisions WHERE complaint_id = $1', ['CMP-900005'])).rows).toHaveLength(1);
  });

  it('an override above the actor keeps the case in HITL reassigned upward, keeps the gate reason, and the next approver dispatches', async () => {
    const r = await post('TEAM_LEAD', '/v1/reviews/CMP-900005/override', { di_band: 'MODERATE', direct_loss: '200.00', justification_note: NOTE });
    expect(r.statusCode).toBe(200);
    const d = r.json() as { status: string; total_redress: string; required_authority: string; redress: { override_note: string }; letter: { version: number; compliance_checks: Array<{ check_id: string; passed: boolean }> }; gate: { gate_reasons: string[] } };
    expect(d).toMatchObject({ status: 'HITL_PENDING', total_redress: '400.00', required_authority: 'MANAGER' });
    expect(d.redress.override_note).toBe(NOTE);
    expect(d.gate.gate_reasons).toContain('REDRESS_OVER_150');
    expect(d.letter.version).toBe(2);
    expect(d.letter.compliance_checks.find((c) => c.check_id === 'C3')?.passed).toBe(true);

    const rows = await stack.db.query<{ override_of: string | null }>('SELECT override_of FROM redress_decisions WHERE complaint_id = $1 ORDER BY created_at, decision_id', ['CMP-900005']);
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.filter((x) => x.override_of !== null)).toHaveLength(1);

    const refused = await post('TEAM_LEAD', '/v1/reviews/CMP-900005/approve', {});
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toEqual({ error: 'INSUFFICIENT_AUTHORITY', required_authority: 'MANAGER' });

    const ok = await post('MANAGER', '/v1/reviews/CMP-900005/approve', {});
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ status: 'DISPATCHED', total_redress: '400.00' });
    expect((await row('CMP-900005')).approval_basis).toBe('HUMAN_MANAGER');
  });
});

describe('letter editing', () => {
  it('saving creates version 2 with the checklist re-run; a mandatory failure blocks approval with 422', async () => {
    const before = (await app.inject({ method: 'GET', url: '/v1/complaints/CMP-900004', headers: await as('MANAGER') })).json() as { letter: { body: string } };
    const edited = before.letter.body.replace(/If you are not happy[^\n]*\n\n/, '');
    expect(edited).not.toBe(before.letter.body);

    const r = await post('ANALYST', '/v1/reviews/CMP-900004/letter', { body: edited }, 'PUT');
    expect(r.statusCode).toBe(200);
    const l = r.json() as { version: number; author: string; compliance_checks: Array<{ check_id: string; passed: boolean }> };
    expect(l.version).toBe(2);
    expect(l.author).toBe('REV-ANALYST-01');
    expect(l.compliance_checks.find((c) => c.check_id === 'C1')?.passed).toBe(false);

    const blocked = await post('TEAM_LEAD', '/v1/reviews/CMP-900004/approve', {});
    expect(blocked.statusCode).toBe(422);
    expect(blocked.json()).toEqual({ error: 'LETTER_COMPLIANCE_FAIL' });
    expect((await row('CMP-900004')).status).not.toBe('DISPATCHED');
  });

  it('refuses an empty or oversized letter with 400', async () => {
    expect((await post('ANALYST', '/v1/reviews/CMP-900004/letter', { body: '' }, 'PUT')).statusCode).toBe(400);
    expect((await post('ANALYST', '/v1/reviews/CMP-900004/letter', { body: 'x'.repeat(20_001) }, 'PUT')).statusCode).toBe(400);
  });
});

describe('re-triage limit (data-model Complaint.retriage_count)', () => {
  it('accepts two requests with 202 and answers the third with 409 RETRIAGE_LIMIT_REACHED', async () => {
    for (const n of [1, 2]) {
      const r = await post('MANAGER', '/v1/reviews/CMP-900001/retriage', { retriage_hint: `Check the account history again, pass ${n}.` });
      expect(r.statusCode).toBe(202);
      expect(r.json()).toMatchObject({ status: 'RETRIAGE_REQUESTED', retriage_count: n });
      await api.idle();
      expect((await row('CMP-900001')).status).toBe('HITL_PENDING');
    }
    const third = await post('MANAGER', '/v1/reviews/CMP-900001/retriage', { retriage_hint: 'One more time please.' });
    expect(third.statusCode).toBe(409);
    expect(third.json()).toEqual({ error: 'RETRIAGE_LIMIT_REACHED' });
    expect((await row('CMP-900001')).retriage_count).toBe(2);
  });

  it('refuses an empty hint with 400', async () => {
    expect((await post('MANAGER', '/v1/reviews/CMP-900001/retriage', { retriage_hint: '' })).statusCode).toBe(400);
  });
});

describe('escalation', () => {
  it('reaches terminal ESCALATED with a reason, and a second escalation is refused with 409', async () => {
    const r = await post('INTERNAL_OMBUDSMAN', '/v1/reviews/CMP-900003/escalate', { reason: 'Legal threat needs the investigations team.' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ status: 'ESCALATED' });
    const again = await post('INTERNAL_OMBUDSMAN', '/v1/reviews/CMP-900003/escalate', { reason: 'Again.' });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'INVALID_STATE' });
    expect((await post('INTERNAL_OMBUDSMAN', '/v1/reviews/CMP-900003/approve', {})).statusCode).toBe(409);
  });

  it('answers an unknown case with 404 and a malformed id with 400', async () => {
    expect((await post('MANAGER', '/v1/reviews/CMP-NOPE/approve', {})).statusCode).toBe(404);
    expect((await post('MANAGER', '/v1/reviews/bad%20id/approve', {})).statusCode).toBe(400);
  });
});
