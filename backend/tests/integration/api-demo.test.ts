// T-DEMO-01: demo run endpoint and batch exclude integration tests (sub-task 1).
// Tests are written first (Principle V) and will fail until the implementation is complete.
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

// The gold cases the demo runs; the setup batch must leave them RECEIVED.
const GOLD = ['CMP-GOLD-0412', 'CMP-GOLD-0094', 'CMP-GOLD-1189'];

let stack: Stack;
let app: Awaited<ReturnType<typeof buildServer>>;
let api: ReturnType<typeof wireApi>;
const auth = async (role: 'ANALYST' | 'TEAM_LEAD' | 'MANAGER') => ({
  authorization: `Bearer ${await signToken(env, role)}`,
});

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

describe('POST /v1/demo/run — role checks', () => {
  it('requires a token (401 when no authorization)', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/demo/run', payload: { complaint_ids: ['CMP-GOLD-0412'] } });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'UNAUTHENTICATED' });
  });

  it('refuses ANALYST with 403 FORBIDDEN', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/demo/run',
      headers: await auth('ANALYST'),
      payload: { complaint_ids: ['CMP-GOLD-0412'] },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'FORBIDDEN' });
  });

  it('refuses TEAM_LEAD with 403 FORBIDDEN', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/demo/run',
      headers: await auth('TEAM_LEAD'),
      payload: { complaint_ids: ['CMP-GOLD-0412'] },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'FORBIDDEN' });
  });
});

describe('POST /v1/demo/run — input validation', () => {
  it('refuses an empty id list with 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/demo/run',
      headers: await auth('MANAGER'),
      payload: { complaint_ids: [] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'INVALID_REQUEST' });
  });

  it('refuses more than 5 ids with 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/demo/run',
      headers: await auth('MANAGER'),
      payload: { complaint_ids: ['A', 'B', 'C', 'D', 'E', 'F'] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'INVALID_REQUEST' });
  });

  it('refuses an id that does not exist in the database', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/demo/run',
      headers: await auth('MANAGER'),
      payload: { complaint_ids: ['CMP-DOES-NOT-EXIST'] },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: 'COMPLAINTS_NOT_RECEIVED' });
  });

  it('refuses an id that is not in RECEIVED status and starts nothing', async () => {
    // Process one case that is not a demo gold case, so it is no longer RECEIVED
    const batch = await app.inject({
      method: 'POST',
      url: '/v1/batch/run',
      headers: await auth('MANAGER'),
      payload: { limit: 1, concurrency: 1, exclude: GOLD },
    });
    expect(batch.statusCode).toBe(202);
    await api.idle();

    // The case was processed — it is no longer RECEIVED
    const processed = (
      await stack.db.query<{ complaint_id: string; status: string }>(
        "SELECT complaint_id, status FROM complaints WHERE status != 'RECEIVED' LIMIT 1",
      )
    ).rows[0]!;

    const res = await app.inject({
      method: 'POST',
      url: '/v1/demo/run',
      headers: await auth('MANAGER'),
      payload: { complaint_ids: [processed.complaint_id] },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: 'COMPLAINTS_NOT_RECEIVED' });
  });
});

describe('POST /v1/demo/run — happy path', () => {
  it('Manager can demo-run CMP-GOLD-0412; it is dispatched straight through', async () => {
    const check = (
      await stack.db.query<{ status: string }>(
        "SELECT status FROM complaints WHERE complaint_id = 'CMP-GOLD-0412'",
      )
    ).rows[0];
    expect(check?.status, 'precondition: gold case untouched by earlier tests').toBe('RECEIVED');

    const res = await app.inject({
      method: 'POST',
      url: '/v1/demo/run',
      headers: await auth('MANAGER'),
      payload: { complaint_ids: ['CMP-GOLD-0412'] },
    });
    expect(res.statusCode).toBe(202);
    const body = res.json() as { queued: string[] };
    expect(body.queued).toEqual(['CMP-GOLD-0412']);

    await api.idle();
    const row = (
      await stack.db.query<{ status: string }>(
        "SELECT status FROM complaints WHERE complaint_id = 'CMP-GOLD-0412'",
      )
    ).rows[0]!;
    expect(row.status).toBe('DISPATCHED');
  });

  it('CMP-GOLD-0094 reaches HITL_PENDING with P1 when run via demo', async () => {
    const check = (
      await stack.db.query<{ status: string }>(
        "SELECT status FROM complaints WHERE complaint_id = 'CMP-GOLD-0094'",
      )
    ).rows[0];
    expect(check?.status, 'precondition: gold case untouched by earlier tests').toBe('RECEIVED');

    const res = await app.inject({
      method: 'POST',
      url: '/v1/demo/run',
      headers: await auth('MANAGER'),
      payload: { complaint_ids: ['CMP-GOLD-0094'] },
    });
    expect(res.statusCode).toBe(202);
    await api.idle();

    const row = (
      await stack.db.query<{ status: string; priority: string }>(
        "SELECT status, priority FROM complaints WHERE complaint_id = 'CMP-GOLD-0094'",
      )
    ).rows[0]!;
    expect(row.status).toBe('HITL_PENDING');
    expect(row.priority).toBe('P1');
  });
});

describe('POST /v1/batch/run — exclude field', () => {
  it('excluded ids remain RECEIVED after batch', async () => {
    // Pick any RECEIVED cases; we will exclude CMP-GOLD-1189 if present
    const received = (
      await stack.db.query<{ complaint_id: string }>(
        "SELECT complaint_id FROM complaints WHERE status = 'RECEIVED' ORDER BY complaint_id LIMIT 3",
      )
    ).rows.map((r) => r.complaint_id);

    expect(received.length, 'precondition: at least 2 RECEIVED cases remain').toBeGreaterThanOrEqual(2);

    const toExclude = received[0]!;
    const res = await app.inject({
      method: 'POST',
      url: '/v1/batch/run',
      headers: await auth('MANAGER'),
      payload: { limit: received.length, concurrency: 1, exclude: [toExclude] },
    });
    expect(res.statusCode).toBe(202);
    await api.idle();

    const row = (
      await stack.db.query<{ status: string }>(
        'SELECT status FROM complaints WHERE complaint_id = $1',
        [toExclude],
      )
    ).rows[0]!;
    expect(row.status).toBe('RECEIVED');
  });

  it('refuses exclude with invalid id format with 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/batch/run',
      headers: await auth('MANAGER'),
      payload: { exclude: ['bad id!'] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'INVALID_REQUEST' });
  });

  it('refuses extra properties (strict schema still enforced)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/batch/run',
      headers: await auth('MANAGER'),
      payload: { limit: 1, extra: true },
    });
    expect(res.statusCode).toBe(400);
  });
});
