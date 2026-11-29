// T044: MCP-T01 secure-query-executor (contracts/mcp-tools.md).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { secureQueryHandlers } from '../../src/mcp/secure-query-executor/server.ts';
import { buildMock } from '../../src/mocks/index.ts';
import { newMigratedDb, pgliteExecutor } from '../helpers/pglite.ts';

const TOKEN = 'mcp-service-token-0123456789';
const MOCK_TOKEN = 'mock-service-token-0123456789';
const AS_OF = '2026-03-02T09:00:00.000Z';

let db: PGlite;
let close: () => Promise<void>;
let h: ReturnType<typeof secureQueryHandlers>;

const call = (over: Record<string, unknown> = {}, bearer: string | null = TOKEN) =>
  h.execute_query(bearer ?? undefined, { query_name: 'PG_CUSTOMER_PROFILE', params: { customer_id: 'C1' }, caller_id: 'AGT-01', as_of: AS_OF, ...over });

beforeAll(async () => {
  db = await newMigratedDb();
  await db.exec(`INSERT INTO complaints(complaint_id, customer_id, channel, received_at, raw_text)
    VALUES ('CMP-000001','C1','EMAIL','2026-02-01T10:00:00Z','x'), ('CMP-000002','C1','EMAIL','2025-10-01T10:00:00Z','y')`);
  const mock = await buildMock('T24', { token: MOCK_TOKEN, faultsEnabled: true, latencyMinMs: 0, latencyMaxMs: 0, timeoutFaultMs: 50 });
  await mock.listen({ host: '127.0.0.1', port: 0 });
  const addr = mock.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  close = () => mock.close();
  h = secureQueryHandlers({
    sql: pgliteExecutor(db, 'mcp_ro'),
    serviceToken: TOKEN,
    t24: { baseUrl: `http://127.0.0.1:${port}`, token: MOCK_TOKEN },
  });
});
afterAll(async () => {
  await close();
});

describe('MCP-T01 contract', () => {
  it('runs an allow-listed query and returns the contract fields', async () => {
    const r = await call();
    expect(r).toMatchObject({ status: 'OK', query_name: 'PG_CUSTOMER_PROFILE', row_count: 1, window_limited: false, source_system: 'POSTGRES' });
    expect(typeof r.latency_ms).toBe('number');
  });

  it('an unknown query_name and extra params are INVALID_REQUEST', async () => {
    expect((await call({ query_name: 'DROP_TABLE' })).status).toBe('INVALID_REQUEST');
    expect((await call({ params: { customer_id: 'C1', extra: 1 } })).status).toBe('INVALID_REQUEST');
  });

  it('has no raw SQL field: a sql argument is rejected', async () => {
    expect((await call({ sql: 'SELECT 1' })).status).toBe('INVALID_REQUEST');
  });

  it('a missing token, caller_id or an unknown caller is DENIED', async () => {
    expect((await call({}, null)).status).toBe('DENIED');
    expect((await call({}, 'wrong-token-wrong-token')).status).toBe('DENIED');
    expect((await call({ caller_id: undefined })).status).toBe('DENIED');
    expect((await call({ caller_id: 'AGT-04' })).status).toBe('DENIED');
  });

  it('an empty result is EMPTY', async () => {
    expect((await call({ params: { customer_id: 'NOPE' } })).status).toBe('EMPTY');
  });

  it('PG_PRIOR_COMPLAINTS_90D only returns complaints inside the 90 day window', async () => {
    const r = await call({ query_name: 'PG_PRIOR_COMPLAINTS_90D', params: { customer_id: 'C1', as_of: AS_OF } });
    expect((r.rows as Array<{ complaint_id: string }>).map((x) => x.complaint_id)).toEqual(['CMP-000001']);
  });

  it('every write attempt through the mcp_ro role fails', async () => {
    const ro = pgliteExecutor(db, 'mcp_ro');
    await expect(ro.query(`INSERT INTO customers VALUES ('X','STANDARD','a','b','EMAIL','{}','{}','{}')`)).rejects.toThrow();
    await expect(ro.query(`UPDATE complaints SET raw_text = 'z'`)).rejects.toThrow();
    await expect(ro.query(`DELETE FROM complaints`)).rejects.toThrow();
  });

  it('no query can reach schema ground_truth', async () => {
    const ro = pgliteExecutor(db, 'mcp_ro');
    await expect(ro.query('SELECT * FROM ground_truth.expected')).rejects.toThrow();
  });

  it('T24 queries go through the mock; a 503 is UNAVAILABLE', async () => {
    const ok = await call({ query_name: 'T24_ACCOUNTS', params: { customer_id: 'CUST-000412' } });
    expect(ok).toMatchObject({ status: 'OK', source_system: 'T24' });
    const down = await call({ query_name: 'T24_ACCOUNTS', params: { customer_id: 'CUST-900008' } });
    expect(down.status).toBe('UNAVAILABLE');
  });

  it('T24 beyond 90 days returns window_limited true', async () => {
    const r = await call({
      query_name: 'T24_TRANSACTIONS',
      params: { account_id: 'ACC-000412-01', from: '2025-10-01T00:00:00.000Z', to: AS_OF },
    });
    expect(r).toMatchObject({ status: 'OK', window_limited: true });
  });
});
