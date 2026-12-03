// T111: security hardening checks (security policy §3, §4, §6, §8, §9, §10). Runs in-process on 127.0.0.1.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import net from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Writable } from 'node:stream';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signToken } from '../../src/api/auth.ts';
import type { ApiDeps } from '../../src/api/context.ts';
import { buildServer, listen } from '../../src/api/server.ts';
import { loadEnv } from '../../src/config/env.ts';
import { startContextBrokerServer } from '../../src/mcp/context-broker/server.ts';
import { buildIndex } from '../../src/mcp/context-broker/index-builder.ts';
import { secureQueryHandlers } from '../../src/mcp/secure-query-executor/server.ts';
import { buildMock } from '../../src/mocks/index.ts';
import type { SqlExecutor } from '../../src/persistence/sql.ts';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const SECRET = 'hardening-signing-secret-0123456789abcdef';
const RAW_TEXT = 'My private complaint wording that must never reach a log line 7731';
const DB_MESSAGE = 'password authentication failed for user "app_rw" relation "complaints" /srv/app/node_modules/pg/lib/client.js:526';

const envWith = (over: Record<string, string> = {}) =>
  loadEnv({
    NODE_ENV: 'test',
    JWT_SIGNING_SECRET: SECRET,
    MCP_SERVICE_TOKEN: 'mcp-token-0123456789abcdef',
    MOCK_SERVICE_TOKEN: 'mock-token-0123456789abcdef',
    ...over,
  });

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? sources(p) : n.endsWith('.ts') ? [p] : [];
  });

/** A database that always fails with a message that would leak internals if it reached a client. */
const failingSql: SqlExecutor = {
  query: async () => {
    throw new Error(DB_MESSAGE);
  },
  transaction: async () => {
    throw new Error(DB_MESSAGE);
  },
  close: async () => undefined,
};
const failingApi = { orch: { sql: failingSql, clock: { now: () => new Date('2026-03-02T09:00:00Z') } } } as unknown as ApiDeps;

const connects = (host: string, port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const s = net.connect({ host, port, timeout: 1000 });
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
    s.once('timeout', () => (s.destroy(), resolve(false)));
  });

const externalIPv4 = (): string | undefined =>
  Object.values(networkInterfaces())
    .flat()
    .find((i) => i && i.family === 'IPv4' && !i.internal)?.address;

describe('network binding', () => {
  it('no source file binds to 0.0.0.0 or listens without an explicit host', () => {
    for (const f of sources(SRC)) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/0\.0\.0\.0/);
      expect(text, f).not.toMatch(/\.listen\(\s*(\d+|port|ports\[\w+\])\s*\)/);
    }
  });

  it('the API server, a mock bank API and an MCP server accept connections on 127.0.0.1 only', async () => {
    const api = await buildServer(envWith());
    await listen(api, 0);
    const mock = await buildMock('T24', { token: 'mock-token-0123456789abcdef', faultsEnabled: false, latencyMinMs: 0, latencyMaxMs: 0, timeoutFaultMs: 10 });
    await mock.listen({ host: '127.0.0.1', port: 0 });
    const mcp = await startContextBrokerServer({ getIndex: () => buildIndex(), serviceToken: 'mcp-token-0123456789abcdef', port: 0 });
    try {
      const ports = [(api.server.address() as net.AddressInfo).port, (mock.server.address() as net.AddressInfo).port, mcp.port];
      expect((api.server.address() as net.AddressInfo).address).toBe('127.0.0.1');
      expect((mock.server.address() as net.AddressInfo).address).toBe('127.0.0.1');
      for (const p of ports) expect(await connects('127.0.0.1', p), `loopback ${p}`).toBe(true);
      const external = externalIPv4();
      if (external) for (const p of ports) expect(await connects(external, p), `${external}:${p}`).toBe(false);
    } finally {
      await mcp.close();
      await mock.close();
      await api.close();
    }
  });
});

describe('error handling and logging', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  let logs = '';
  beforeAll(async () => {
    const sink = new Writable({
      write(chunk: Buffer, _enc, cb) {
        logs += chunk.toString();
        cb();
      },
    });
    app = await buildServer(envWith({ DEV_AUTH_ENABLED: 'true' }), failingApi, { logDestination: sink });
  });
  afterAll(async () => app.close());

  it('an internal failure returns only a generic body: no stack trace, database message or path', async () => {
    const token = await signToken(envWith(), 'MANAGER');
    const res = await app.inject({ method: 'GET', url: '/v1/complaints/CMP-100001', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'INTERNAL_ERROR' });
    for (const leak of ['password', 'relation', 'node_modules', 'client.js', ' at ', 'stack']) expect(res.body).not.toContain(leak);
  });

  it('logs never contain raw_text or the bearer token', async () => {
    const token = await signToken(envWith(), 'MANAGER');
    const res = await app.inject({
      method: 'POST',
      url: '/v1/complaints',
      headers: { authorization: `Bearer ${token}` },
      payload: { customer_id: 'C1', channel: 'EMAIL', raw_text: RAW_TEXT },
    });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain(RAW_TEXT);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs).not.toContain(RAW_TEXT);
    expect(logs).not.toContain(token);
  });

  it('a malformed body is a generic 400', async () => {
    const token = await signToken(envWith(), 'MANAGER');
    const res = await app.inject({ method: 'POST', url: '/v1/complaints', headers: { authorization: `Bearer ${token}` }, payload: { nonsense: true } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'INVALID_REQUEST' });
  });
});

describe('authentication', () => {
  it('the dev-token route is absent when DEV_AUTH_ENABLED is false', async () => {
    const app = await buildServer(envWith({ DEV_AUTH_ENABLED: 'false' }));
    try {
      const res = await app.inject({ method: 'POST', url: '/v1/auth/dev-token', payload: { role: 'MANAGER' } });
      expect(res.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('DEV_AUTH_ENABLED=true is refused in production', () => {
    expect(() => envWith({ DEV_AUTH_ENABLED: 'true', NODE_ENV: 'production' })).toThrow();
  });

  it('a JWT with the wrong audience is rejected with a generic 401', async () => {
    const app = await buildServer(envWith());
    try {
      const token = await new SignJWT({ role: 'MANAGER' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject('REV-MANAGER-01')
        .setIssuer('clearview-dev')
        .setAudience('some-other-api')
        .setIssuedAt()
        .setExpirationTime('8h')
        .sign(new TextEncoder().encode(SECRET));
      const res = await app.inject({ method: 'GET', url: '/v1/whoami', headers: { authorization: `Bearer ${token}` } });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: 'UNAUTHENTICATED' });
    } finally {
      await app.close();
    }
  });

  it('every non-public route requires a token', async () => {
    const app = await buildServer(envWith(), failingApi);
    try {
      for (const [method, url] of [
        ['GET', '/v1/complaints'],
        ['GET', '/v1/summary'],
        ['POST', '/v1/complaints'],
        ['POST', '/v1/batch/run'],
        ['POST', '/v1/demo/run'],
        ['POST', '/v1/reviews/CMP-100001/approve'],
      ] as const) {
        const res = await app.inject({ method, url });
        expect(res.statusCode, `${method} ${url}`).toBe(401);
      }
    } finally {
      await app.close();
    }
  });

  it('the demo/run route requires MANAGER role', async () => {
    const app = await buildServer(envWith({ DEV_AUTH_ENABLED: 'true' }), failingApi);
    try {
      for (const role of ['ANALYST', 'TEAM_LEAD'] as const) {
        const token = await signToken(envWith(), role);
        const res = await app.inject({
          method: 'POST',
          url: '/v1/demo/run',
          headers: { authorization: `Bearer ${token}` },
          payload: { complaint_ids: ['CMP-TEST-01'] },
        });
        expect(res.statusCode, `demo/run as ${role}`).toBe(403);
        expect(res.json()).toEqual({ error: 'FORBIDDEN' });
      }
    } finally {
      await app.close();
    }
  });
});

describe('no raw SQL path', () => {
  const call = (args: Record<string, unknown>) =>
    secureQueryHandlers({ sql: failingSql, serviceToken: 'mcp-token-0123456789abcdef', t24: { baseUrl: 'http://127.0.0.1:1', token: 'x' } }).execute_query(
      'mcp-token-0123456789abcdef',
      { query_name: 'PG_CUSTOMER_PROFILE', params: { customer_id: 'C1' }, caller_id: 'AGT-01', ...args },
    );

  it('MCP-T01 accepts only named queries: a sql argument or an unknown name is INVALID_REQUEST', async () => {
    expect((await call({ sql: 'SELECT 1' })).status).toBe('INVALID_REQUEST');
    expect((await call({ query_name: 'SELECT * FROM customers' })).status).toBe('INVALID_REQUEST');
    expect((await call({ params: { customer_id: "C1'; DROP TABLE customers;--", extra: 1 } })).status).toBe('INVALID_REQUEST');
  });

  it('no API route or MCP handler takes SQL text from a request', () => {
    for (const dir of ['api', 'mcp']) {
      for (const f of sources(join(SRC, dir))) {
        expect(readFileSync(f, 'utf8'), f).not.toMatch(/(req|request)\.(body|query|params)[^;\n]*\.(sql|query_text|statement)\b/);
      }
    }
  });
});
