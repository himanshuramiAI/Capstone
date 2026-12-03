// Composition root of the `backend` service: HTTP API, orchestrator and deadline sweep. It reaches the mock bank APIs and the
// four MCP servers (separate `mocks` and `mcp` services) over 127.0.0.1. Agents hold no database credentials: only this
// process (role app_rw) and the audit reader (role audit_writer, read side of GET .../audit) connect to Postgres.
import { fileURLToPath } from 'node:url';
import { GatewayModelClient, ReplayModelClient, type ModelClient } from '@clearview/agents';
import { ANCHOR, BANK_HOLIDAYS_2026 } from '@clearview/db/fixtures';
import { FixedClock, SystemClock, type Clock } from '@clearview/shared';
import { mcpAuditPort, mcpNotify, mcpToolPort, restPort, type McpUrls } from './adapters/clients.ts';
import { buildServer, listen } from './api/server.ts';
import { wireApi } from './api/wire.ts';
import { BIND_HOST, loadEnv, type Env } from './config/env.ts';
import { AuditStore } from './persistence/audit-store.ts';
import { executorForRole } from './persistence/connections.ts';
import type { OrchestratorDeps } from './orchestrator/context.ts';
import { startDeadlineSweep } from './sweep/deadline-sweep.ts';

const RECORDINGS = fileURLToPath(new URL('../../agents/recordings/', import.meta.url));

const modelFor = (env: Env): ModelClient => {
  if (env.MODEL_MODE === 'replay') return new ReplayModelClient(RECORDINGS);
  if (!env.MODEL_GATEWAY_URL || !env.MODEL_GATEWAY_TOKEN || !env.MODEL_ID_STRONG) {
    throw new Error('MODEL_MODE=gateway needs MODEL_GATEWAY_URL, MODEL_GATEWAY_TOKEN and MODEL_ID_STRONG');
  }
  return new GatewayModelClient({
    url: env.MODEL_GATEWAY_URL,
    token: env.MODEL_GATEWAY_TOKEN,
    modelId: env.MODEL_ID_STRONG,
    noTemperatureModels: env.MODEL_NO_TEMPERATURE,
  });
};

export const main = async (): Promise<void> => {
  const env = loadEnv();
  const clock: Clock = env.CLOCK_MODE === 'fixed' ? new FixedClock(env.CLOCK_FIXED_ANCHOR ?? ANCHOR) : new SystemClock();
  const mock = (p: number): string => `http://${BIND_HOST}:${p}`;
  const mcp = (p: number): string => `http://${BIND_HOST}:${p}/mcp`;
  const urls: McpUrls = { T01: mcp(env.MCP_T01_PORT), T02: mcp(env.MCP_T02_PORT), T03: mcp(env.MCP_T03_PORT), T04: mcp(env.MCP_T04_PORT) };

  const orch: OrchestratorDeps = {
    sql: executorForRole(env, 'app_rw'),
    audit: mcpAuditPort(urls, env.MCP_SERVICE_TOKEN),
    agents: {
      model: modelFor(env),
      prompt_set: env.PROMPT_SET,
      tools: mcpToolPort(urls, env.MCP_SERVICE_TOKEN),
      rest: restPort(
        { CAMS: mock(env.MOCK_CAMS_PORT), FSC: mock(env.MOCK_FSC_PORT), VERINT: mock(env.MOCK_VERINT_PORT) },
        env.MOCK_SERVICE_TOKEN,
      ),
      // Model ids are configuration only (never hard-coded).
      models: { fast: env.MODEL_ID_FAST ?? 'replay-fast', strong: env.MODEL_ID_STRONG ?? 'replay-strong' },
      holidays: BANK_HOLIDAYS_2026,
    },
    notify: mcpNotify(urls, env.MCP_SERVICE_TOKEN),
    clock,
    notUpheldStpEnabled: env.NOT_UPHELD_STP_ENABLED,
    log: (event, fields) => process.stdout.write(`${JSON.stringify({ level: 'info', event, ...fields })}\n`),
  };

  const api = wireApi(orch, new AuditStore(executorForRole(env, 'audit_writer')), { demoStepPauseMs: env.DEMO_STEP_PAUSE_MS });
  const app = await buildServer(env, api);
  startDeadlineSweep(orch);
  await listen(app, env.BACKEND_PORT);
};

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/backend/src/main.ts')) {
  main().catch((e: unknown) => {
    process.stderr.write(`${JSON.stringify({ level: 'fatal', error_class: e instanceof Error ? e.name : 'ERROR' })}\n`);
    process.exit(1);
  });
}
