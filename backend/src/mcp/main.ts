// Entrypoint for the `mcp` service: MCP-T01..T04 over Streamable HTTP, bound to 127.0.0.1 only.
import { FixedClock, SystemClock, type Clock } from '@clearview/shared';
import { ANCHOR } from '@clearview/db/fixtures';
import { BIND_HOST, loadEnv } from '../config/env.ts';
import { AuditStore } from '../persistence/audit-store.ts';
import { executorForRole } from '../persistence/connections.ts';
import { startAuditLoggerServer } from './audit-logger/server.ts';
import { buildIndex } from './context-broker/index-builder.ts';
import { startContextBrokerServer } from './context-broker/server.ts';
import { startNotificationServer } from './notification-service/server.ts';
import { startSecureQueryServer } from './secure-query-executor/server.ts';

const env = loadEnv();
const clock: Clock = env.CLOCK_MODE === 'fixed' ? new FixedClock(env.CLOCK_FIXED_ANCHOR ?? ANCHOR) : new SystemClock();
const index = buildIndex();

await startSecureQueryServer({
  sql: executorForRole(env, 'mcp_ro'),
  serviceToken: env.MCP_SERVICE_TOKEN,
  t24: { baseUrl: `http://${BIND_HOST}:${env.MOCK_T24_PORT}`, token: env.MOCK_SERVICE_TOKEN },
  port: env.MCP_T01_PORT,
});
await startContextBrokerServer({ getIndex: () => index, serviceToken: env.MCP_SERVICE_TOKEN, port: env.MCP_T02_PORT });
await startNotificationServer({
  sql: executorForRole(env, 'app_rw'),
  serviceToken: env.MCP_SERVICE_TOKEN,
  failureRate: env.NOTIFY_FAILURE_RATE,
  clock,
  port: env.MCP_T03_PORT,
});
await startAuditLoggerServer({
  store: new AuditStore(executorForRole(env, 'audit_writer')),
  serviceToken: env.MCP_SERVICE_TOKEN,
  port: env.MCP_T04_PORT,
});
process.stdout.write(`${JSON.stringify({ level: 'info', event: 'mcp_listening' })}\n`);
