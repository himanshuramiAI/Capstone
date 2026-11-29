import { afterEach, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { buildServer } from '../../src/api/server.ts';
import { loadEnv } from '../../src/config/env.ts';

const SECRET = 'unit-test-signing-secret-0123456789abcdef';
const baseEnv = {
  NODE_ENV: 'test',
  JWT_SIGNING_SECRET: SECRET,
  MCP_SERVICE_TOKEN: 'mcp-token-0123456789abcdef',
  MOCK_SERVICE_TOKEN: 'mock-token-0123456789abcdef',
  MODEL_MODE: 'replay',
  CLOCK_MODE: 'fixed',
  CLOCK_FIXED_ANCHOR: '2026-03-02T09:00:00Z',
};

const make = (over: Record<string, string> = {}) => buildServer(loadEnv({ ...baseEnv, ...over }));

const forge = (claims: { iss?: string; aud?: string; exp?: string; secret?: string; role?: string }) =>
  new SignJWT({ role: claims.role ?? 'ANALYST' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('REV-ANALYST-01')
    .setIssuer(claims.iss ?? 'clearview-dev')
    .setAudience(claims.aud ?? 'clearview-api')
    .setIssuedAt()
    .setExpirationTime(claims.exp ?? '8h')
    .sign(new TextEncoder().encode(claims.secret ?? SECRET));

let app: Awaited<ReturnType<typeof make>> | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('dev-token route', () => {
  it('returns 404 when DEV_AUTH_ENABLED is not "true"', async () => {
    app = await make({ DEV_AUTH_ENABLED: 'false' });
    const res = await app.inject({ method: 'POST', url: '/v1/auth/dev-token', payload: { role: 'MANAGER' } });
    expect(res.statusCode).toBe(404);
  });

  it('issues a token with sub, role, iss, aud, iat and an 8 hour exp when enabled', async () => {
    app = await make({ DEV_AUTH_ENABLED: 'true' });
    const res = await app.inject({ method: 'POST', url: '/v1/auth/dev-token', payload: { role: 'MANAGER' } });
    expect(res.statusCode).toBe(200);
    const { token } = res.json() as { token: string };
    const claims = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as Record<string, unknown>;
    expect(claims.role).toBe('MANAGER');
    expect(claims.sub).toEqual(expect.any(String));
    expect(claims.iss).toBe('clearview-dev');
    expect(claims.aud).toBe('clearview-api');
    expect(claims.iat).toEqual(expect.any(Number));
    expect((claims.exp as number) - (claims.iat as number)).toBe(8 * 3600);
  });

  it('rejects an unknown role with a generic 400', async () => {
    app = await make({ DEV_AUTH_ENABLED: 'true' });
    const res = await app.inject({ method: 'POST', url: '/v1/auth/dev-token', payload: { role: 'ROOT' } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'INVALID_REQUEST' });
  });
});

describe('token verification on protected routes', () => {
  const call = async (token?: string) => {
    app = await make({ DEV_AUTH_ENABLED: 'true' });
    return app.inject({
      method: 'GET',
      url: '/v1/whoami',
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  };

  it('accepts a valid token', async () => {
    const res = await call(await forge({ role: 'TEAM_LEAD' }));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ role: 'TEAM_LEAD' });
  });

  it.each([
    ['wrong signature', () => forge({ secret: 'another-secret-another-secret-123456' })],
    ['wrong issuer', () => forge({ iss: 'evil' })],
    ['wrong audience', () => forge({ aud: 'other-api' })],
    ['expired', () => forge({ exp: '-1h' })],
  ])('rejects a token with %s using a generic body', async (_n, make2) => {
    const res = await call(await make2());
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'UNAUTHENTICATED' });
  });

  it('rejects a missing token and an unknown role claim', async () => {
    expect((await call()).statusCode).toBe(401);
    expect((await call(await forge({ role: 'ROOT' }))).statusCode).toBe(401);
  });
});
