// T017 (contract half): MCP-T04 audit-logger handlers and one real Streamable HTTP round trip.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { AuditStore } from '../../src/persistence/audit-store.ts';
import { auditLoggerHandlers, startAuditLoggerServer } from '../../src/mcp/audit-logger/server.ts';
import { newMigratedDb, pgliteExecutor } from '../helpers/pglite.ts';

const TOKEN = 'unit-test-service-token-0123456789';
let db: PGlite;
let handlers: ReturnType<typeof auditLoggerHandlers>;

const valid = (over: Record<string, unknown> = {}) => ({
  complaint_id: 'CMP-200001',
  event_type: 'AGENT_STARTED',
  actor_type: 'AGENT',
  actor_id: 'AGT-01',
  payload: { step: 'triage' },
  occurred_at: '2026-03-02T09:00:00.000Z',
  caller_id: 'AGT-01',
  ...over,
});

beforeAll(async () => {
  db = await newMigratedDb();
  handlers = auditLoggerHandlers({ store: new AuditStore(pgliteExecutor(db, 'audit_writer')), serviceToken: TOKEN });
});
afterAll(async () => db.close());

describe('MCP-T04 append', () => {
  it('returns status OK with seq, prev_hash, hash and event_id', async () => {
    const r = await handlers.append(TOKEN, valid());
    expect(r.status).toBe('OK');
    expect(r).toMatchObject({ seq: 1, prev_hash: '0'.repeat(64) });
    expect(r.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(typeof r.event_id).toBe('number');
  });

  it('a missing token, a wrong token, a missing caller_id and an unknown caller_id are DENIED', async () => {
    expect((await handlers.append(undefined, valid())).status).toBe('DENIED');
    expect((await handlers.append('wrong-token-wrong-token', valid())).status).toBe('DENIED');
    const { caller_id: _c, ...noCaller } = valid();
    expect((await handlers.append(TOKEN, noCaller)).status).toBe('DENIED');
    expect((await handlers.append(TOKEN, valid({ caller_id: 'nobody' }))).status).toBe('DENIED');
  });

  it('accepts orchestrator and reviewer caller ids', async () => {
    expect((await handlers.append(TOKEN, valid({ caller_id: 'ORC-01', complaint_id: 'CMP-200002' }))).status).toBe('OK');
    expect((await handlers.append(TOKEN, valid({ caller_id: 'rev-team-lead-1', complaint_id: 'CMP-200002' }))).status).toBe('OK');
  });

  it('a payload containing raw_text is INVALID_REQUEST and nothing is written', async () => {
    const r = await handlers.append(TOKEN, valid({ complaint_id: 'CMP-200003', payload: { nested: { raw_text: 'x' } } }));
    expect(r.status).toBe('INVALID_REQUEST');
    expect(await handlers.verify(TOKEN, { complaint_id: 'CMP-200003', caller_id: 'ORC-01' })).toMatchObject({
      events_checked: 0,
    });
  });

  it('an unknown event_type or extra field is INVALID_REQUEST', async () => {
    expect((await handlers.append(TOKEN, valid({ event_type: 'MADE_UP' }))).status).toBe('INVALID_REQUEST');
    expect((await handlers.append(TOKEN, valid({ surprise: 1 }))).status).toBe('INVALID_REQUEST');
  });

  it('50 concurrent appends for one complaint are gap-free', async () => {
    const out = await Promise.all(
      Array.from({ length: 50 }, (_, i) => handlers.append(TOKEN, valid({ complaint_id: 'CMP-200004', payload: { i } }))),
    );
    expect(out.every((o) => o.status === 'OK')).toBe(true);
    expect(out.map((o) => Number(o.seq)).sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });

  it('a store failure is UNAVAILABLE with a generic message', async () => {
    const broken = auditLoggerHandlers({
      store: {
        append: async () => {
          throw new Error('connection refused to db-host:5432');
        },
        verify: async () => ({ valid: true, events_checked: 0 }),
      },
      serviceToken: TOKEN,
    });
    const r = await broken.append(TOKEN, valid());
    expect(r.status).toBe('UNAVAILABLE');
    expect(JSON.stringify(r)).not.toContain('db-host');
  });
});

describe('MCP-T04 verify', () => {
  it('reports valid for an intact chain and requires auth', async () => {
    expect(await handlers.verify(TOKEN, { complaint_id: 'CMP-200004', caller_id: 'ORC-01' })).toMatchObject({
      status: 'OK',
      valid: true,
      events_checked: 50,
    });
    expect((await handlers.verify(undefined, { complaint_id: 'CMP-200004', caller_id: 'ORC-01' })).status).toBe('DENIED');
  });

  it('reports first_broken_seq after a superuser alters a row', async () => {
    await db.exec('ALTER TABLE audit_logs DISABLE TRIGGER USER');
    await db.exec(`UPDATE audit_logs SET payload = '{"tampered":true}'::jsonb WHERE complaint_id='CMP-200004' AND seq = 7`);
    await db.exec('ALTER TABLE audit_logs ENABLE TRIGGER USER');
    expect(await handlers.verify(TOKEN, { complaint_id: 'CMP-200004', caller_id: 'ORC-01' })).toMatchObject({
      valid: false,
      first_broken_seq: 7,
    });
  });

  it('exposes no update or delete tool', () => {
    expect(Object.keys(handlers).sort()).toEqual(['append', 'verify']);
  });
});

describe('MCP-T04 over Streamable HTTP on 127.0.0.1', () => {
  let stop: () => Promise<void>;
  let url: URL;

  beforeAll(async () => {
    const started = await startAuditLoggerServer({
      store: new AuditStore(pgliteExecutor(db, 'audit_writer')),
      serviceToken: TOKEN,
      port: 0,
    });
    stop = started.close;
    url = new URL(`http://127.0.0.1:${started.port}/mcp`);
  });
  afterAll(async () => stop());

  const call = async (token: string | undefined, args: Record<string, unknown>) => {
    const client = new Client({ name: 'test', version: '0.0.0' });
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: token ? { authorization: `Bearer ${token}` } : {} },
    });
    await client.connect(transport);
    try {
      const res = await client.callTool({ name: 'append', arguments: args });
      return JSON.parse((res.content as Array<{ text: string }>)[0]!.text) as Record<string, unknown>;
    } finally {
      await client.close();
    }
  };

  it('appends with a valid bearer token', async () => {
    expect(await call(TOKEN, valid({ complaint_id: 'CMP-200010' }))).toMatchObject({ status: 'OK', seq: 1 });
  });

  it('returns DENIED without a token', async () => {
    expect(await call(undefined, valid({ complaint_id: 'CMP-200011' }))).toMatchObject({ status: 'DENIED' });
  });
});
