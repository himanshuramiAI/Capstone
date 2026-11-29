// Session route (T094): the dev role selector. The token is fetched server-side and stored in an HttpOnly cookie only.
import { cookies } from 'next/headers';
import { AUTHORITIES } from '@clearview/shared/enums';
import {
  SESSION_COOKIE,
  backendBase,
  jsonError,
  readSessionToken,
  sameOrigin,
  sessionCookieOptions,
} from '../../../lib/role-session';

const TIMEOUT_MS = 10_000;

export async function GET(): Promise<Response> {
  const token = await readSessionToken();
  if (!token) return jsonError(401, 'UNAUTHENTICATED');
  try {
    const r = await fetch(`${backendBase()}/v1/whoami`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!r.ok) return jsonError(401, 'UNAUTHENTICATED');
    const who = (await r.json()) as { sub: string; role: string };
    return Response.json(
      { role: who.role, reviewer_id: who.sub },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch {
    return jsonError(502, 'UPSTREAM_UNAVAILABLE');
  }
}

export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return jsonError(403, 'FORBIDDEN');
  const body = (await req.json().catch(() => null)) as { role?: unknown } | null;
  const role = body?.role;
  if (typeof role !== 'string' || !(AUTHORITIES as readonly string[]).includes(role))
    return jsonError(400, 'INVALID_REQUEST');
  try {
    const r = await fetch(`${backendBase()}/v1/auth/dev-token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!r.ok)
      return jsonError(r.status === 404 ? 404 : 502, r.status === 404 ? 'NOT_FOUND' : 'UPSTREAM_UNAVAILABLE');
    const t = (await r.json()) as { token: string; role: string; reviewer_id: string };
    (await cookies()).set(SESSION_COOKIE, t.token, sessionCookieOptions);
    return Response.json(
      { role: t.role, reviewer_id: t.reviewer_id },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch {
    return jsonError(502, 'UPSTREAM_UNAVAILABLE');
  }
}

export async function DELETE(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return jsonError(403, 'FORBIDDEN');
  (await cookies()).delete(SESSION_COOKIE);
  return new Response(null, { status: 204 });
}
