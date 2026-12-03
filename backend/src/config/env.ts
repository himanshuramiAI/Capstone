import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const port = z.coerce.number().int().min(1).max(65535);
const rate = z.coerce.number().min(0).max(1);

// No defaults for any secret (security policy §4).
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  JWT_SIGNING_SECRET: z.string().min(32),
  MCP_SERVICE_TOKEN: z.string().min(16),
  MOCK_SERVICE_TOKEN: z.string().min(16),
  MODEL_MODE: z.enum(['replay', 'gateway']).default('replay'),
  // v3 = gateway-only refined prompts for Triage and Policy; replay recordings exist for v2 only.
  PROMPT_SET: z.enum(['v2', 'v3']).default('v2'),
  // Comma separated model ids that only accept the default temperature (for example the Claude models).
  MODEL_NO_TEMPERATURE: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((s) => s.trim()).filter((s) => s.length > 0)),
  MODEL_GATEWAY_URL: z.string().optional(),
  MODEL_GATEWAY_TOKEN: z.string().optional(),
  MODEL_ID_FAST: z.string().optional(),
  MODEL_ID_STRONG: z.string().optional(),
  DEV_AUTH_ENABLED: bool.default(false),
  CLOCK_MODE: z.enum(['fixed', 'system']).default('fixed'),
  CLOCK_FIXED_ANCHOR: z.string().default('2026-03-02T09:00:00Z'),
  MOCK_LATENCY_MIN_MS: z.coerce.number().int().min(0).default(0),
  MOCK_LATENCY_MAX_MS: z.coerce.number().int().min(0).default(0),
  MOCK_FAULTS_ENABLED: bool.default(false),
  NOTIFY_FAILURE_RATE: rate.default(0),
  // NC-3: single switch. false (default) = NOT_UPHELD and PARTIALLY_UPHELD go to HITL.
  NOT_UPHELD_STP_ENABLED: bool.default(false),
  // Demo only: pause per agent step for runs started from the Workbench demo panel, so the monitor visibly advances.
  // Capped at 10 s: four steps stay far inside the 120 s pipeline budget. 0 = off.
  DEMO_STEP_PAUSE_MS: z.coerce.number().int().min(0).max(10_000).default(0),
  BACKEND_PORT: port.default(4000),
  MOCK_T24_PORT: port.default(4101),
  MOCK_CAMS_PORT: port.default(4102),
  MOCK_FSC_PORT: port.default(4103),
  MOCK_VERINT_PORT: port.default(4104),
  MCP_T01_PORT: port.default(4201),
  MCP_T02_PORT: port.default(4202),
  MCP_T03_PORT: port.default(4203),
  MCP_T04_PORT: port.default(4204),
  APP_RW_DATABASE_URL: z.string().optional(),
  AUDIT_WRITER_DATABASE_URL: z.string().optional(),
  MCP_RO_DATABASE_URL: z.string().optional(),
  EVAL_RO_DATABASE_URL: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

export const loadEnv = (source: Record<string, string | undefined> = process.env): Env => {
  const env = schema.parse(source);
  if (env.DEV_AUTH_ENABLED && env.NODE_ENV === 'production') {
    throw new Error('DEV_AUTH_ENABLED=true is refused when NODE_ENV=production');
  }
  if (env.PROMPT_SET !== 'v2' && env.MODEL_MODE === 'replay') {
    throw new Error('PROMPT_SET=v3 needs MODEL_MODE=gateway (replay recordings exist for v2 only)');
  }
  return env;
};

/** All services bind here and nowhere else (security policy §3). */
export const BIND_HOST = '127.0.0.1';
