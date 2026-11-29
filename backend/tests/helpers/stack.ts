// In-process stack for integration tests and the recordings generator: PGlite (roles via SET ROLE), the four mock bank
// APIs, the four MCP servers over real HTTP on 127.0.0.1, and the orchestrator. Nothing here is used at runtime.
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { ReplayModelClient, type ModelClient } from '@clearview/agents';
import { ANCHOR, BANK_HOLIDAYS_2026, allCases, type SeedCase } from '@clearview/db/fixtures';
import { FixedClock } from '@clearview/shared';
import { mcpAuditPort, mcpNotify, mcpToolPort, restPort, type McpUrls } from '../../src/adapters/clients.ts';
import { OracleModelClient } from '../../src/evaluation/oracle.ts';
import { startAuditLoggerServer, type AuditPort } from '../../src/mcp/audit-logger/server.ts';
import { buildIndex } from '../../src/mcp/context-broker/index-builder.ts';
import { startContextBrokerServer } from '../../src/mcp/context-broker/server.ts';
import { startNotificationServer } from '../../src/mcp/notification-service/server.ts';
import { startSecureQueryServer } from '../../src/mcp/secure-query-executor/server.ts';
import { buildMock, type MockKind } from '../../src/mocks/index.ts';
import { AuditStore } from '../../src/persistence/audit-store.ts';
import type { SqlExecutor } from '../../src/persistence/sql.ts';
import type { OrchestratorDeps } from '../../src/orchestrator/context.ts';
import { seedCases } from '../../../db/src/seed.ts';
import { newMigratedDb, pgliteExecutor } from './pglite.ts';

export const MCP_TOKEN = 'mcp-service-token-0123456789';
export const MOCK_TOKEN = 'mock-service-token-0123456789';

export interface StackOptions {
  cases?: readonly SeedCase[];
  /** 'replay' reads agents/recordings; 'oracle' answers from the seeded plan (used only to generate recordings). */
  model?: 'replay' | 'oracle' | ModelClient;
  recordingsDir?: string;
  notifyFailureRate?: number;
  faultsEnabled?: boolean;
  /** Simulated mock bank latency range in ms (default 0). */
  mockLatencyMs?: { min: number; max: number };
  notUpheldStpEnabled?: boolean;
  /** Wraps the audit port, for fault injection. */
  wrapAudit?: (inner: AuditPort) => AuditPort;
  deps?: Partial<OrchestratorDeps>;
  withPrecedents?: boolean;
}

export interface Stack {
  db: PGlite;
  appRw: SqlExecutor;
  auditReader: AuditStore;
  deps: OrchestratorDeps;
  clock: FixedClock;
  urls: McpUrls;
  close: () => Promise<void>;
}

export const RECORDINGS_DIR = fileURLToPath(new URL('../../../agents/recordings/', import.meta.url));

export const startStack = async (o: StackOptions = {}): Promise<Stack> => {
  const db = await newMigratedDb();
  await seedCases({ query: (sql, params) => db.query(sql, params) }, o.cases ?? allCases(), {
    precedents: o.withPrecedents ?? true,
  });

  const closers: Array<() => Promise<void>> = [];
  const mockPorts: Partial<Record<MockKind, number>> = {};
  for (const kind of ['T24', 'CAMS', 'FSC', 'VERINT'] as const) {
    const app = await buildMock(kind, {
      token: MOCK_TOKEN,
      faultsEnabled: o.faultsEnabled ?? false,
      latencyMinMs: o.mockLatencyMs?.min ?? 0,
      latencyMaxMs: o.mockLatencyMs?.max ?? 0,
      timeoutFaultMs: 50,
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const addr = app.server.address();
    mockPorts[kind] = typeof addr === 'object' && addr ? addr.port : 0;
    closers.push(() => app.close());
  }
  const base = (k: MockKind): string => `http://127.0.0.1:${mockPorts[k]}`;

  const clock = new FixedClock(ANCHOR);
  const appRw = pgliteExecutor(db, 'app_rw');
  const index = buildIndex();

  const t01 = await startSecureQueryServer({
    sql: pgliteExecutor(db, 'mcp_ro'),
    serviceToken: MCP_TOKEN,
    t24: { baseUrl: base('T24'), token: MOCK_TOKEN },
    port: 0,
  });
  const t02 = await startContextBrokerServer({ getIndex: () => index, serviceToken: MCP_TOKEN, port: 0 });
  const t03 = await startNotificationServer({
    sql: appRw,
    serviceToken: MCP_TOKEN,
    failureRate: o.notifyFailureRate ?? 0,
    clock,
    port: 0,
  });
  const auditReader = new AuditStore(pgliteExecutor(db, 'audit_writer'));
  const t04 = await startAuditLoggerServer({ store: auditReader, serviceToken: MCP_TOKEN, port: 0 });
  closers.push(t01.close, t02.close, t03.close, t04.close);

  const url = (p: number): string => `http://127.0.0.1:${p}/mcp`;
  const urls: McpUrls = { T01: url(t01.port), T02: url(t02.port), T03: url(t03.port), T04: url(t04.port) };

  const model: ModelClient =
    typeof o.model === 'object'
      ? o.model
      : o.model === 'oracle'
        ? new OracleModelClient()
        : new ReplayModelClient(o.recordingsDir ?? RECORDINGS_DIR);

  const inner = mcpAuditPort(urls, MCP_TOKEN);
  const deps: OrchestratorDeps = {
    sql: appRw,
    audit: o.wrapAudit ? o.wrapAudit(inner) : inner,
    agents: {
      model,
      tools: mcpToolPort(urls, MCP_TOKEN),
      rest: restPort({ CAMS: base('CAMS'), FSC: base('FSC'), VERINT: base('VERINT') }, MOCK_TOKEN),
      models: { fast: 'model-fast', strong: 'model-strong' },
      holidays: BANK_HOLIDAYS_2026,
    },
    notify: mcpNotify(urls, MCP_TOKEN),
    clock,
    notUpheldStpEnabled: o.notUpheldStpEnabled ?? false,
    auditRetry: { attempts: 2, backoffMs: 1 },
    sleep: async () => undefined,
    ...o.deps,
  };

  return {
    db,
    appRw,
    auditReader,
    deps,
    clock,
    urls,
    close: async () => {
      for (const c of closers.reverse()) await c();
      await db.close();
    },
  };
};
