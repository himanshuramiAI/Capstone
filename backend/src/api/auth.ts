import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import { AUTHORITIES, type Authority } from '@clearview/shared';
import type { Env } from '../config/env.ts';
import { ApiError } from './errors.ts';

export const ISSUER = 'clearview-dev';
export const AUDIENCE = 'clearview-api';
const TTL_SECONDS = 8 * 3600;

/** Synthetic reviewer ids per role (no real people). */
export const REVIEWER_ID: Readonly<Record<Authority, string>> = {
  ANALYST: 'REV-ANALYST-01',
  TEAM_LEAD: 'REV-TEAMLEAD-01',
  MANAGER: 'REV-MANAGER-01',
  INTERNAL_OMBUDSMAN: 'REV-OMBUDSMAN-01',
};

export interface Principal {
  sub: string;
  role: Authority;
}

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
  }
}

const key = (env: Env) => new TextEncoder().encode(env.JWT_SIGNING_SECRET);

export const signToken = (env: Env, role: Authority): Promise<string> =>
  new SignJWT({ role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(REVIEWER_ID[role])
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + TTL_SECONDS)
    .sign(key(env));

/** Verifies signature, issuer, audience and expiry; the role comes only from the verified claim. */
export const verifyToken = async (env: Env, token: string): Promise<Principal> => {
  const { payload } = await jwtVerify(token, key(env), {
    issuer: ISSUER,
    audience: AUDIENCE,
    algorithms: ['HS256'],
  });
  const role = z.enum(AUTHORITIES).parse(payload.role);
  if (typeof payload.sub !== 'string') throw new Error('missing sub');
  return { sub: payload.sub, role };
};

export const makeAuthHook =
  (env: Env) =>
  async (req: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) throw new ApiError(401, 'UNAUTHENTICATED');
    try {
      req.principal = await verifyToken(env, token);
    } catch {
      throw new ApiError(401, 'UNAUTHENTICATED');
    }
  };

/** Dev role selector. Mounted only when DEV_AUTH_ENABLED=true. Not production identity. */
export const registerDevAuth = (app: FastifyInstance, env: Env): void => {
  if (!env.DEV_AUTH_ENABLED) return;
  app.log.warn('DEV_AUTH_ENABLED: development role selector is mounted; this is not production identity');
  app.post('/v1/auth/dev-token', async (req) => {
    const body = z.object({ role: z.enum(AUTHORITIES) }).strict().safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'INVALID_REQUEST');
    return {
      token: await signToken(env, body.data.role),
      role: body.data.role,
      reviewer_id: REVIEWER_ID[body.data.role],
      expires_at: new Date(Date.now() + TTL_SECONDS * 1000).toISOString(),
    };
  });
};
