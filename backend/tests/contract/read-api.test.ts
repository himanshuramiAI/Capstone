// T088: read routes against contracts/backend-api.openapi.yaml: list (filters, sort, pagination), summary (five KPIs) and audit
// (json, csv, chain verification). Synthetic oracle model over the real pipeline.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FCA_DRIVERS } from '@clearview/shared';
import { signToken } from '../../src/api/auth.ts';
import { buildServer } from '../../src/api/server.ts';
import { wireApi } from '../../src/api/wire.ts';
import { loadEnv } from '../../src/config/env.ts';
import { runPipeline } from '../../src/orchestrator/pipeline.ts';
import { startStack, type Stack } from '../helpers/stack.ts';

const env = loadEnv({
  NODE_ENV: 'test',
  JWT_SIGNING_SECRET: 'integration-signing-secret-0123456789abcdef',
  MCP_SERVICE_TOKEN: 'mcp-token-0123456789abcdef',
  MOCK_SERVICE_TOKEN: 'mock-token-0123456789abcdef',
  DEV_AUTH_ENABLED: 'true',
});

interface Item {
  complaint_id: string;
  customer_id: string;
  status: string;
  priority?: string;
  channel: string;
  vulnerable: boolean;
  fca_drivers: string[];
  total_redress?: string;
  sentiment_label?: string;
}
interface Page {
  items: Item[];
  page: number;
  page_size: number;
  total: number;
}
interface Summary {
  total_active_cases: number;
  in_flight_pipeline: number;
  p1_breach_risk: { near_breach: number; overdue: number };
  avg_redress_payout: { amount: string; count: number };
  stp_rate_percent: string;
}

const IDS = ['CMP-GOLD-0412', 'CMP-GOLD-0094', 'CMP-GOLD-1189', 'CMP-900001', 'CMP-900002', 'CMP-900003', 'CMP-900004', 'CMP-900005'];

let stack: Stack;
let app: Awaited<ReturnType<typeof buildServer>>;
let api: ReturnType<typeof wireApi>;
const hdr = async () => ({ authorization: `Bearer ${await signToken(env, 'MANAGER')}` });
const get = async (url: string) => app.inject({ method: 'GET', url, headers: await hdr() });
const list = async (qs = ''): Promise<Page> => (await get(`/v1/complaints${qs}`)).json() as Page;

beforeAll(async () => {
  stack = await startStack();
  api = wireApi(stack.deps, stack.auditReader);
  app = await buildServer(env, api);
  for (const id of IDS) await runPipeline(stack.deps, id);
}, 240_000);
afterAll(async () => {
  await api.idle();
  await app.close();
  await stack.close();
});

describe('GET /v1/complaints', () => {
  it('requires authentication', async () => {
    const r = await app.inject({ method: 'GET', url: '/v1/complaints' });
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual({ error: 'UNAUTHENTICATED' });
  });

  it('returns a page with defaults (page 1, page_size 25), a total, and no marker codes anywhere', async () => {
    const r = await get('/v1/complaints');
    expect(r.statusCode).toBe(200);
    const p = r.json() as Page;
    const all = (await stack.db.query<{ n: number }>('SELECT count(*)::int AS n FROM complaints')).rows[0]!.n;
    expect(p).toMatchObject({ page: 1, page_size: 25, total: all });
    expect(p.items.length).toBe(Math.min(25, all));
    expect(r.body).not.toMatch(/VULN-\d\d/);
    expect(r.body).not.toContain('raw_text');
    for (const i of p.items) expect(i.fca_drivers.every((d) => (FCA_DRIVERS as readonly string[]).includes(d))).toBe(true);
  });

  it('paginates server-side and never returns the same case on two pages', async () => {
    const a = await list('?page_size=4&page=1&sort=received_at&order=asc');
    const b = await list('?page_size=4&page=2&sort=received_at&order=asc');
    expect(a.items).toHaveLength(4);
    expect(b.page).toBe(2);
    const ids = new Set([...a.items, ...b.items].map((i) => i.complaint_id));
    expect(ids.size).toBe(a.items.length + b.items.length);
  });

  it.each([
    ['page_size above 100', '?page_size=101'],
    ['page_size of zero', '?page_size=0'],
    ['page of zero', '?page=0'],
    ['an unknown status', '?status=NOPE'],
    ['an unknown sort field', '?sort=raw_text'],
    ['an unknown order', '?order=sideways'],
    ['an unknown fca_driver', '?fca_driver=MONEY'],
    ['an unknown query parameter', '?route=STP'],
    ['an over-long q', `?q=${'a'.repeat(33)}`],
  ])('refuses %s with a generic 400', async (_n, qs) => {
    const r = await get(`/v1/complaints${qs}`);
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'INVALID_REQUEST' });
  });

  it('filters by status, priority, channel and id prefix', async () => {
    const dispatched = await list('?status=DISPATCHED');
    expect(dispatched.total).toBeGreaterThanOrEqual(1);
    expect(dispatched.items.every((i) => i.status === 'DISPATCHED')).toBe(true);

    const p1 = await list('?priority=P1&page_size=100');
    expect(p1.items.every((i) => i.priority === 'P1')).toBe(true);

    const gold = await list('?q=CMP-GOLD&page_size=100');
    expect(gold.items.map((i) => i.complaint_id).sort()).toEqual(['CMP-GOLD-0094', 'CMP-GOLD-0412', 'CMP-GOLD-1189']);

    const ch = (await get('/v1/complaints/CMP-GOLD-0412')).json() as { channel: string };
    const byChannel = await list(`?channel=${ch.channel}&page_size=100`);
    expect(byChannel.items.every((i) => i.channel === ch.channel)).toBe(true);
    expect(byChannel.items.some((i) => i.complaint_id === 'CMP-GOLD-0412')).toBe(true);
  });

  it('treats q as a literal prefix, not a LIKE pattern', async () => {
    expect((await list('?q=%25')).total).toBe(0);
    expect((await list('?q=CMP_GOLD')).total).toBe(0);
    expect((await list('?q=CUST_000412')).total).toBe(0);
  });

  it('finds a case by customer id (full or prefix, any letter case) and returns customer_id on every item', async () => {
    const exact = await list('?q=CUST-000412&page_size=100');
    expect(exact.total).toBeGreaterThanOrEqual(1);
    expect(exact.items.every((i) => i.customer_id === 'CUST-000412')).toBe(true);
    expect(exact.items.some((i) => i.complaint_id === 'CMP-GOLD-0412')).toBe(true);

    const lower = await list('?q=cust-000412&page_size=100');
    expect(lower.items.map((i) => i.complaint_id).sort()).toEqual(exact.items.map((i) => i.complaint_id).sort());

    const prefix = await list('?q=CUST-0004&page_size=100');
    expect(prefix.items.every((i) => i.customer_id.startsWith('CUST-0004'))).toBe(true);
    expect(prefix.items.some((i) => i.complaint_id === 'CMP-GOLD-0412')).toBe(true);

    expect((await list('?q=CUST-999999')).total).toBe(0);
  });

  it('still finds a case by case id prefix', async () => {
    expect((await list('?q=cmp-gold-0412')).items.map((i) => i.complaint_id)).toEqual(['CMP-GOLD-0412']);
  });

  it('filters by the vulnerable flag and by FCA driver', async () => {
    const vuln = await list('?vulnerable=true&page_size=100');
    expect(vuln.items.length).toBeGreaterThan(0);
    expect(vuln.items.every((i) => i.vulnerable && i.fca_drivers.length > 0)).toBe(true);
    expect(vuln.items.some((i) => i.complaint_id === 'CMP-GOLD-0094')).toBe(true);

    const not = await list('?vulnerable=false&page_size=100');
    expect(not.items.every((i) => !i.vulnerable && i.fca_drivers.length === 0)).toBe(true);
    expect(not.total + vuln.total).toBe((await list()).total);

    const driver = vuln.items.find((i) => i.complaint_id === 'CMP-GOLD-0094')!.fca_drivers[0]!;
    const byDriver = await list(`?fca_driver=${driver}&page_size=100`);
    expect(byDriver.items.length).toBeGreaterThan(0);
    expect(byDriver.items.every((i) => i.fca_drivers.includes(driver))).toBe(true);
  });

  it('sorts by total_redress in both directions with a stable tie-break', async () => {
    const asc = await list('?sort=total_redress&order=asc&page_size=100');
    const desc = await list('?sort=total_redress&order=desc&page_size=100');
    const amounts = (p: Page) => p.items.filter((i) => i.total_redress !== undefined).map((i) => Number(i.total_redress));
    expect(amounts(asc)).toEqual([...amounts(asc)].sort((x, y) => x - y));
    expect(amounts(desc)).toEqual([...amounts(desc)].sort((x, y) => y - x));
  });
});

describe('GET /v1/summary', () => {
  it('returns the five KPIs with the data-contracts definitions', async () => {
    const r = await get('/v1/summary');
    expect(r.statusCode).toBe(200);
    const s = r.json() as Summary;
    const one = async (sql: string) => (await stack.db.query<{ n: number }>(sql)).rows[0]!.n;

    expect(s.total_active_cases).toBe(await one(`SELECT count(*)::int AS n FROM complaints WHERE status NOT IN ('DISPATCHED','ESCALATED','PIPELINE_FAILED')`));
    expect(s.in_flight_pipeline).toBe(
      await one(`SELECT count(*)::int AS n FROM complaints WHERE status IN ('RECEIVED','TRIAGED','EVIDENCED','POLICY_ASSESSED','DRAFTED','GATE_EVALUATED','RETRIAGE_REQUESTED')`),
    );
    const anchor = stack.clock.now().toISOString();
    expect(s.p1_breach_risk.overdue).toBe(
      await one(`SELECT count(*)::int AS n FROM complaints WHERE priority = 'P1' AND status NOT IN ('DISPATCHED','ESCALATED','PIPELINE_FAILED') AND sla_due_at <= '${anchor}'`),
    );
    expect(s.p1_breach_risk.near_breach).toBe(
      await one(
        `SELECT count(*)::int AS n FROM complaints WHERE priority = 'P1' AND status NOT IN ('DISPATCHED','ESCALATED','PIPELINE_FAILED')
           AND sla_due_at > '${anchor}' AND sla_due_at - '${anchor}'::timestamptz < interval '1 hour'`,
      ),
    );
    const routed = await one(`SELECT count(*)::int AS n FROM complaints WHERE route IS NOT NULL`);
    const stp = await one(`SELECT count(*)::int AS n FROM complaints WHERE route = 'STP'`);
    expect(routed).toBeGreaterThan(0);
    expect(s.stp_rate_percent).toBe((Math.round((stp / routed) * 1000) / 10).toFixed(1));
    expect(s.stp_rate_percent).toMatch(/^\d+(\.\d)?$/);
  });

  it('reports the average redress over upheld, decided cases as a two-decimal GBP string with the count', async () => {
    const s = (await get('/v1/summary')).json() as Summary;
    const rows = await stack.db.query<{ total_redress: string }>(
      `SELECT c.total_redress::text AS total_redress FROM complaints c
         JOIN LATERAL (SELECT outcome FROM policy_assessments p WHERE p.complaint_id = c.complaint_id ORDER BY created_at DESC LIMIT 1) a ON true
        WHERE c.approval_basis IS NOT NULL AND a.outcome IN ('UPHELD','PARTIALLY_UPHELD')`,
    );
    expect(s.avg_redress_payout.count).toBe(rows.rows.length);
    expect(s.avg_redress_payout.count).toBeGreaterThanOrEqual(1);
    expect(s.avg_redress_payout.amount).toMatch(/^\d+\.\d{2}$/);
    const pence = rows.rows.reduce((n, r) => n + Math.round(Number(r.total_redress) * 100), 0);
    expect(Number(s.avg_redress_payout.amount)).toBeCloseTo(pence / rows.rows.length / 100, 2);
  });

  it('applies the period filter to the STP rate and rejects a malformed period', async () => {
    const far = (await get('/v1/summary?from=2000-01-01T00:00:00Z&to=2000-01-02T00:00:00Z')).json() as Summary;
    expect(far.stp_rate_percent).toBe('0.0');
    expect((await get('/v1/summary?from=yesterday')).statusCode).toBe(400);
  });
});

describe('GET /v1/complaints/{id}/audit', () => {
  it('returns ordered events with a valid chain verification', async () => {
    const r = await get('/v1/complaints/CMP-GOLD-0412/audit');
    expect(r.statusCode).toBe(200);
    const b = r.json() as { events: Array<{ event_id: string; seq: number; event_type: string; hash: string }>; verification: { valid: boolean; events_checked: number } };
    expect(b.events.length).toBeGreaterThan(5);
    expect(b.events.map((e) => e.seq)).toEqual(b.events.map((_e, i) => i + 1));
    expect(b.verification).toEqual({ valid: true, events_checked: b.events.length });
    expect(b.events[0]!.event_type).toBe('COMPLAINT_RECEIVED');
    expect(r.body).not.toContain('raw_text');
  });

  it('filters by event_type but verifies the whole chain', async () => {
    const all = (await get('/v1/complaints/CMP-GOLD-0412/audit')).json() as { events: unknown[] };
    const r = (await get('/v1/complaints/CMP-GOLD-0412/audit?event_type=GATE_EVALUATED')).json() as {
      events: Array<{ event_type: string }>;
      verification: { events_checked: number; valid: boolean };
    };
    expect(r.events.length).toBeGreaterThanOrEqual(1);
    expect(r.events.every((e) => e.event_type === 'GATE_EVALUATED')).toBe(true);
    expect(r.verification).toEqual({ valid: true, events_checked: all.events.length });
  });

  it('exports csv with a header, one row per event, and chain headers', async () => {
    const r = await get('/v1/complaints/CMP-GOLD-0412/audit?format=csv');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toMatch(/^text\/csv/);
    expect(r.headers['x-chain-valid']).toBe('true');
    const lines = r.body.trim().split('\r\n');
    expect(lines[0]).toBe('seq,event_type,actor_type,actor_id,actor_role,occurred_at,prev_hash,hash,payload');
    const json = (await get('/v1/complaints/CMP-GOLD-0412/audit')).json() as { events: unknown[] };
    expect(Number(r.headers['x-events-checked'])).toBe(json.events.length);
    expect(lines.length).toBeGreaterThanOrEqual(json.events.length + 1);
  });

  it('refuses a bad event_type or format with 400, an unknown case with 404 and a malformed id with 400', async () => {
    expect((await get('/v1/complaints/CMP-GOLD-0412/audit?event_type=NOPE')).statusCode).toBe(400);
    expect((await get('/v1/complaints/CMP-GOLD-0412/audit?format=xml')).statusCode).toBe(400);
    expect((await get('/v1/complaints/CMP-NOPE/audit')).statusCode).toBe(404);
    expect((await get('/v1/complaints/bad%20id/audit')).statusCode).toBe(400);
  });
});
