// Entrypoint for the `mocks` service: the four mock bank APIs, bound to 127.0.0.1 only.
import { loadSuite } from '@clearview/db/suite';
import { loadEnv } from '../config/env.ts';
import { startMocks } from './index.ts';

// Serve all 300 seeded cases (not only gold and hard-stop), so the mocks and the seeded complaints cannot drift apart.
loadSuite();
const env = loadEnv();
await startMocks(
  { T24: env.MOCK_T24_PORT, CAMS: env.MOCK_CAMS_PORT, FSC: env.MOCK_FSC_PORT, VERINT: env.MOCK_VERINT_PORT },
  {
    token: env.MOCK_SERVICE_TOKEN,
    faultsEnabled: env.MOCK_FAULTS_ENABLED,
    latencyMinMs: env.MOCK_LATENCY_MIN_MS,
    latencyMaxMs: env.MOCK_LATENCY_MAX_MS,
    timeoutFaultMs: 6_000,
  },
);
process.stdout.write(`${JSON.stringify({ level: 'info', event: 'mocks_listening' })}\n`);
