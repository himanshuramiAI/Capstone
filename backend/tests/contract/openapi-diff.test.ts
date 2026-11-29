// T110: the routes the server actually registers (read from @fastify/swagger) must match the operations in
// specs/001-complaints-swarm-slice/contracts/backend-api.openapi.yaml, in both directions.
// Scope: routes register as plain Fastify handlers validated by zod inside the handler, so the generated document carries
// method and path but no request or response schemas. Schemas are therefore checked by the behavioural contract tests
// (read-api, review-api, auth) rather than by this diff.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/api/server.ts';
import type { ApiDeps } from '../../src/api/context.ts';
import { loadEnv } from '../../src/config/env.ts';

const CONTRACT = fileURLToPath(
  new URL('../../../specs/001-complaints-swarm-slice/contracts/backend-api.openapi.yaml', import.meta.url),
);
/** Server-only routes that are deliberately not part of the published contract. */
const INTERNAL_ONLY = new Set(['GET /v1/whoami']);
const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

type PathItem = Partial<Record<(typeof METHODS)[number], unknown>>;
const operations = (paths: Record<string, PathItem>): Set<string> =>
  new Set(
    Object.entries(paths).flatMap(([p, item]) =>
      METHODS.filter((m) => item[m] !== undefined).map((m) => `${m.toUpperCase()} ${p}`),
    ),
  );

let generated: Set<string>;
let contract: Set<string>;
let app: Awaited<ReturnType<typeof buildServer>>;

beforeAll(async () => {
  const env = loadEnv({
    NODE_ENV: 'test',
    JWT_SIGNING_SECRET: 'contract-signing-secret-0123456789abcdef',
    MCP_SERVICE_TOKEN: 'mcp-token-0123456789abcdef',
    MOCK_SERVICE_TOKEN: 'mock-token-0123456789abcdef',
    DEV_AUTH_ENABLED: 'true',
  });
  // Routes touch the dependencies only when a request runs, so registration needs no database.
  app = await buildServer(env, {} as ApiDeps);
  await app.ready();
  const doc = app.swagger() as { paths: Record<string, PathItem> };
  generated = new Set([...operations(doc.paths)].filter((o) => !INTERNAL_ONLY.has(o)));
  const spec = parse(readFileSync(CONTRACT, 'utf8')) as { paths: Record<string, PathItem> };
  contract = operations(spec.paths);
});
afterAll(async () => app?.close());

describe('generated OpenAPI against the contract', () => {
  it('registers every operation the contract declares', () => {
    expect([...contract].filter((o) => !generated.has(o)).sort()).toEqual([]);
  });

  it('registers no operation the contract does not declare', () => {
    expect([...generated].filter((o) => !contract.has(o)).sort()).toEqual([]);
  });

  it('covers a non-trivial surface', () => {
    expect(contract.size).toBeGreaterThanOrEqual(13);
  });
});
