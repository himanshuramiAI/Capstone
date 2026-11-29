// T043: mock bank APIs against contracts/mock-bank-apis.openapi.yaml.
import { describe, expect, it } from 'vitest';
import { buildMock, type MockKind, type MockOptions } from '../../src/mocks/index.ts';

const TOKEN = 'mock-service-token-0123456789';
const AS_OF = '2026-03-02T09:00:00.000Z';
const opts = (over: Partial<MockOptions> = {}): MockOptions => ({
  token: TOKEN,
  faultsEnabled: false,
  latencyMinMs: 0,
  latencyMaxMs: 0,
  timeoutFaultMs: 50,
  ...over,
});
const headers = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${TOKEN}`, 'x-as-of': AS_OF, ...extra });

const get = async (kind: MockKind, url: string, over: Partial<MockOptions> = {}, h = headers()) => {
  const app = await buildMock(kind, opts(over));
  try {
    return await app.inject({ method: 'GET', url, headers: h });
  } finally {
    await app.close();
  }
};

describe('authentication', () => {
  it('every mock requires the bearer token', async () => {
    const app = await buildMock('T24', opts());
    expect((await app.inject({ method: 'GET', url: '/accounts?customer_id=CUST-000412' })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url: '/accounts?customer_id=CUST-000412', headers: { authorization: 'Bearer nope-nope-nope-nope' } })).statusCode,
    ).toBe(401);
    await app.close();
  });

  it('a missing customer_id is a 400 with a generic body', async () => {
    const r = await get('T24', '/accounts');
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'INVALID_REQUEST' });
  });
});

describe('T24 (INT-01)', () => {
  it('accounts are a pure function of customer_id and byte-identical across calls', async () => {
    const a = await get('T24', '/accounts?customer_id=CUST-000412');
    const b = await get('T24', '/accounts?customer_id=CUST-000412');
    expect(a.statusCode).toBe(200);
    expect(a.body).toBe(b.body);
    const body = a.json() as { accounts: Array<{ account_id: string; balance: string }> };
    expect(body.accounts[0]!.account_id).toBe('ACC-000412-01');
    expect(body.accounts[0]!.balance).toMatch(/^-?\d+\.\d{2}$/);
  });

  it('an unknown customer has no accounts', async () => {
    expect((await get('T24', '/accounts?customer_id=CUST-NOPE')).json()).toEqual({ accounts: [] });
  });

  it('serves only the 90 days up to X-As-Of and sets window_limited', async () => {
    const q = (from: string) =>
      `/transactions?account_id=ACC-000412-01&from=${encodeURIComponent(from)}&to=${encodeURIComponent(AS_OF)}`;
    const limited = (await get('T24', q('2025-10-01T00:00:00.000Z'))).json() as { window_limited: boolean };
    expect(limited.window_limited).toBe(true);
    const inside = (await get('T24', q('2026-02-01T00:00:00.000Z'))).json() as {
      window_limited: boolean;
      transactions: Array<{ type: string; fee_ledger_ref?: string }>;
    };
    expect(inside.window_limited).toBe(false);
    expect(inside.transactions.filter((t) => t.type === 'FEE')).toHaveLength(2);
  });

  it('transactions require X-As-Of', async () => {
    const r = await get('T24', `/transactions?account_id=ACC-000412-01&from=2026-02-01T00:00:00Z&to=${AS_OF}`, {}, {
      authorization: `Bearer ${TOKEN}`,
    } as never);
    expect(r.statusCode).toBe(400);
  });
});

describe('CAMS, FSC and Verint', () => {
  it('CAMS returns cards with ATM logs for the ATM gold case', async () => {
    const r = (await get('CAMS', '/cards?customer_id=CUST-001189')).json() as {
      cards: Array<{ atm_logs: Array<{ dispensed_amount: string; fault_code?: string }> }>;
    };
    expect(r.cards[0]!.atm_logs[0]).toMatchObject({ dispensed_amount: '0.00', fault_code: 'CASH_NOT_DISPENSED' });
  });

  it('FSC returns the CRM record, with vulnerability_flags only from the CRM', async () => {
    const r = (await get('FSC', '/customers?customer_id=CUST-900001')).json() as { vulnerability_flags: string[]; tier: string };
    expect(r.vulnerability_flags).toEqual(['VULN-02']);
    expect((await get('FSC', '/customers?customer_id=CUST-000412')).json()).toMatchObject({ vulnerability_flags: [] });
  });

  it('FSC 404s an unknown customer so it is recorded as EMPTY, never invented', async () => {
    expect((await get('FSC', '/customers?customer_id=CUST-NOPE')).statusCode).toBe(404);
  });

  it('Verint returns the transcript by ref and 404s when there is none', async () => {
    const ok = await get('VERINT', '/transcripts?transcript_ref=TRN-000094');
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ transcript_ref: 'TRN-000094', customer_id: 'CUST-000094' });
    expect((await get('VERINT', '/transcripts?customer_id=CUST-000412')).statusCode).toBe(404);
  });
});

describe('fault injection (only when MOCK_FAULTS_ENABLED=true)', () => {
  it('X-Mock-Fault is ignored when faults are disabled', async () => {
    const r = await get('T24', '/accounts?customer_id=CUST-000412', {}, headers({ 'x-mock-fault': 'unavailable' }));
    expect(r.statusCode).toBe(200);
  });

  it('unavailable returns 503, empty returns an empty body, timeout stalls then fails', async () => {
    const on = { faultsEnabled: true };
    expect((await get('T24', '/accounts?customer_id=CUST-000412', on, headers({ 'x-mock-fault': 'unavailable' }))).statusCode).toBe(503);
    expect((await get('T24', '/accounts?customer_id=CUST-000412', on, headers({ 'x-mock-fault': 'empty' }))).json()).toEqual({ accounts: [] });
    const t0 = Date.now();
    const slow = await get('T24', '/accounts?customer_id=CUST-000412', on, headers({ 'x-mock-fault': 'timeout' }));
    expect(slow.statusCode).toBe(504);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(45);
  });

  it('a fault scripted on the seeded case applies deterministically when enabled', async () => {
    const on = { faultsEnabled: true };
    expect((await get('T24', '/accounts?customer_id=CUST-900008', on)).statusCode).toBe(503);
    expect((await get('T24', '/accounts?customer_id=CUST-900008')).statusCode).toBe(200);
  });
});

describe('latency', () => {
  it('honours MOCK_LATENCY_MIN_MS and MOCK_LATENCY_MAX_MS and is zero by default in tests', async () => {
    const t0 = Date.now();
    await get('T24', '/accounts?customer_id=CUST-000412');
    expect(Date.now() - t0).toBeLessThan(40);
    const t1 = Date.now();
    await get('T24', '/accounts?customer_id=CUST-000412', { latencyMinMs: 60, latencyMaxMs: 60 });
    expect(Date.now() - t1).toBeGreaterThanOrEqual(55);
  });

  it('the latency for a given customer is deterministic', async () => {
    const { latencyFor } = await import('../../src/mocks/middleware.ts');
    expect(latencyFor('CUST-000412', 50, 400)).toBe(latencyFor('CUST-000412', 50, 400));
    const v = latencyFor('CUST-000412', 50, 400);
    expect(v).toBeGreaterThanOrEqual(50);
    expect(v).toBeLessThanOrEqual(400);
    expect(latencyFor('x', 0, 0)).toBe(0);
  });
});
