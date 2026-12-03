// Playwright harness (T090): the real backend API over the in-process test stack (PGlite, mock bank APIs, MCP servers),
// synthetic oracle model, fixed clock. Seeded cases are run through the pipeline before the API starts listening. Test-only.
import { buildServer, listen } from '../../src/api/server.ts';
import { wireApi } from '../../src/api/wire.ts';
import { loadEnv } from '../../src/config/env.ts';
import { runPipeline } from '../../src/orchestrator/pipeline.ts';
import { startStack } from './stack.ts';

const PORT = 4000;
// Only the cases the three journeys use: an STP case, the vulnerable case and a Manager-level case.
const CASES = ['CMP-GOLD-0412', 'CMP-GOLD-0094', 'CMP-GOLD-1189'];

const env = loadEnv({
  NODE_ENV: 'test',
  JWT_SIGNING_SECRET: 'e2e-signing-secret-0123456789abcdef0123',
  MCP_SERVICE_TOKEN: 'e2e-mcp-token-0123456789abcdef',
  MOCK_SERVICE_TOKEN: 'e2e-mock-token-0123456789abcdef',
  DEV_AUTH_ENABLED: 'true',
  BACKEND_PORT: String(PORT),
});

const stack = await startStack();
for (const id of CASES) await runPipeline(stack.deps, id);
const api = wireApi(stack.deps, stack.auditReader);
const app = await buildServer(env, api);
await listen(app, PORT);
process.stdout.write(`e2e backend ready on 127.0.0.1:${PORT}\n`);

const stop = async (): Promise<void> => {
  await app.close();
  await stack.close();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
