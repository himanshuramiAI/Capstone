// MCP-T01 secure-query-executor (read-only). Seven allow-listed named queries, no raw SQL, role `mcp_ro`.
// T24 queries go to the mock T24 service. Failure modes: T24 503 or timeout -> UNAVAILABLE; empty -> EMPTY.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { QUERY_NAMES, type QueryName } from '@clearview/shared';
import type { SqlExecutor } from '../../persistence/sql.ts';
import {
  asText,
  callerAllowed,
  denied,
  hostMcp,
  MCP_CALL_TIMEOUT_MS,
  tokenMatches,
  withTimeout,
  type McpStatus,
  type StartedMcp,
} from '../common.ts';

export interface SecureQueryDeps {
  /** Must be connected as the `mcp_ro` role. */
  sql: SqlExecutor;
  serviceToken: string;
  t24: { baseUrl: string; token: string };
}

type Out = { status: McpStatus } & Record<string, unknown>;

const ALLOWED_CALLERS = ['AGT-01', 'AGT-02', 'ORC-01'] as const;

const id = z.string().min(1).max(64);
const iso = z.iso.datetime();

const PARAMS: Readonly<Record<QueryName, z.ZodType<Record<string, unknown>>>> = {
  PG_CUSTOMER_PROFILE: z.object({ customer_id: id }).strict(),
  PG_PRIOR_COMPLAINTS_90D: z.object({ customer_id: id, as_of: iso }).strict(),
  PG_COMPLAINT_CASE: z.object({ complaint_id: id }).strict(),
  PG_EVIDENCE_FOR_COMPLAINT: z.object({ complaint_id: id }).strict(),
  PG_REVIEW_QUEUE: z.object({ queue_level: z.string().max(32).optional(), status: z.string().max(32).optional() }).strict(),
  T24_ACCOUNTS: z.object({ customer_id: id }).strict(),
  T24_TRANSACTIONS: z.object({ account_id: id, from: iso, to: iso }).strict(),
};

const requestSchema = z
  .object({
    query_name: z.enum(QUERY_NAMES),
    params: z.record(z.string(), z.unknown()),
    caller_id: z.string(),
    complaint_id: id.optional(),
    as_of: iso.optional(),
  })
  .strict();

const rowsOf = async (sql: SqlExecutor, q: QueryName, p: Record<string, unknown>, ctxComplaint?: string): Promise<unknown[]> => {
  switch (q) {
    case 'PG_CUSTOMER_PROFILE':
      return sql.query(
        `SELECT customer_id, tier, display_name, kyc_tier, preferred_channel, crm_vulnerability_flags, prior_complaint_ids, account_ids
         FROM customers WHERE customer_id = $1`,
        [p.customer_id],
      );
    case 'PG_PRIOR_COMPLAINTS_90D':
      return sql.query(
        `SELECT complaint_id, received_at, issue_category, status FROM complaints
         WHERE customer_id = $1 AND received_at <= $2::timestamptz AND received_at >= $2::timestamptz - interval '90 days'
           AND ($3::text IS NULL OR complaint_id <> $3)
         ORDER BY received_at DESC, complaint_id`,
        [p.customer_id, p.as_of, ctxComplaint ?? null],
      );
    case 'PG_COMPLAINT_CASE':
      // raw_text is deliberately not selected: agents receive it as input and it never travels back through audit.
      return sql.query(
        `SELECT complaint_id, customer_id, channel, received_at, transcript_ref, issue_category, priority, p1_triggers, status,
                route, gate_reasons, legal_threat, hardship_lockout, deadline_alert, retriage_count
         FROM complaints WHERE complaint_id = $1`,
        [p.complaint_id],
      );
    case 'PG_EVIDENCE_FOR_COMPLAINT':
      return sql.query(
        `SELECT evidence_id, complaint_id, source, status, queried_at, latency_ms, reference, amount, posted_at, description, window_limited
         FROM evidence_records WHERE complaint_id = $1 ORDER BY evidence_id`,
        [p.complaint_id],
      );
    case 'PG_REVIEW_QUEUE':
      return sql.query(
        `SELECT review_id, complaint_id, queue_level, priority, reasons, status, opened_at, sla_due_at FROM human_reviews
         WHERE ($1::text IS NULL OR queue_level::text = $1) AND ($2::text IS NULL OR status::text = $2)
         ORDER BY opened_at, review_id`,
        [p.queue_level ?? null, p.status ?? null],
      );
    default:
      return [];
  }
};

const callT24 = async (
  deps: SecureQueryDeps,
  q: 'T24_ACCOUNTS' | 'T24_TRANSACTIONS',
  p: Record<string, unknown>,
  asOf: string | undefined,
): Promise<{ rows: unknown[]; window_limited: boolean }> => {
  const path = q === 'T24_ACCOUNTS' ? '/accounts' : '/transactions';
  const url = new URL(path, deps.t24.baseUrl);
  for (const [k, v] of Object.entries(p)) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${deps.t24.token}`, ...(asOf ? { 'x-as-of': asOf } : {}) },
    signal: AbortSignal.timeout(MCP_CALL_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error('t24 unavailable');
  const body = (await res.json()) as { accounts?: unknown[]; transactions?: unknown[]; window_limited?: boolean };
  return { rows: (q === 'T24_ACCOUNTS' ? body.accounts : body.transactions) ?? [], window_limited: body.window_limited === true };
};

export const secureQueryHandlers = (deps: SecureQueryDeps) => ({
  async execute_query(bearer: string | undefined, args: unknown): Promise<Out> {
    const caller = typeof args === 'object' && args !== null ? (args as Record<string, unknown>).caller_id : undefined;
    if (!tokenMatches(bearer, deps.serviceToken) || !callerAllowed(caller, ALLOWED_CALLERS)) return denied();
    const req = requestSchema.safeParse(args);
    if (!req.success) return { status: 'INVALID_REQUEST' };
    const { query_name, caller_id: _caller, complaint_id, as_of } = req.data;
    const params = PARAMS[query_name].safeParse(req.data.params);
    if (!params.success) return { status: 'INVALID_REQUEST' };
    if (query_name === 'T24_TRANSACTIONS' && !as_of) return { status: 'INVALID_REQUEST' };

    const started = Date.now();
    const isT24 = query_name === 'T24_ACCOUNTS' || query_name === 'T24_TRANSACTIONS';
    const base = { query_name, source_system: isT24 ? 'T24' : 'POSTGRES' };
    try {
      let rows: unknown[];
      let window_limited = false;
      if (isT24) {
        const r = await withTimeout(callT24(deps, query_name, params.data, as_of));
        rows = r.rows;
        window_limited = r.window_limited;
      } else {
        rows = await withTimeout(rowsOf(deps.sql, query_name, params.data, complaint_id));
      }
      return {
        status: rows.length === 0 ? 'EMPTY' : 'OK',
        ...base,
        rows,
        row_count: rows.length,
        window_limited,
        latency_ms: Date.now() - started,
      };
    } catch {
      return {
        status: 'UNAVAILABLE',
        ...base,
        rows: [],
        row_count: 0,
        window_limited: false,
        latency_ms: Date.now() - started,
        error_detail: 'source unavailable',
      };
    }
  },
});

const anyArgs = z.record(z.string(), z.unknown());

export const buildSecureQueryServer = (deps: SecureQueryDeps, bearer: string | undefined): McpServer => {
  const h = secureQueryHandlers(deps);
  const server = new McpServer({ name: 'secure-query-executor', version: '0.1.0' });
  server.registerTool(
    'execute_query',
    { description: 'Run one allow-listed read-only named query (no raw SQL).', inputSchema: anyArgs },
    async (args) => asText(await h.execute_query(bearer, args)),
  );
  return server;
};

export const startSecureQueryServer = (deps: SecureQueryDeps & { port: number }): Promise<StartedMcp> =>
  hostMcp(deps.port, (bearer) => buildSecureQueryServer(deps, bearer));
