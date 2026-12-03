// BFF proxy (T094): forwards an allow-listed set of /v1 routes to the backend with the bearer token taken from the HttpOnly
// session cookie. The browser never holds the token. Path segments are validated; nothing else is forwarded.
import { backendBase, jsonError, readSessionToken, sameOrigin } from '../../../lib/role-session';

// `demo` is the Manager-only demo run (the backend checks the role); `batch` is intentionally not exposed.
const ALLOWED_ROOTS = new Set(['complaints', 'summary', 'reviews', 'demo']);
const SEGMENT = /^[A-Za-z0-9_-]+$/;
const PASS_HEADERS = ['content-type', 'content-disposition', 'x-chain-valid', 'x-events-checked'];
const TIMEOUT_MS = 30_000;

type Ctx = { params: Promise<{ path: string[] }> };

const forward = async (req: Request, ctx: Ctx): Promise<Response> => {
  const { path } = await ctx.params;
  if (path.length === 0 || !ALLOWED_ROOTS.has(path[0]!) || !path.every((s) => SEGMENT.test(s)))
    return jsonError(404, 'NOT_FOUND');
  if (req.method !== 'GET' && !sameOrigin(req)) return jsonError(403, 'FORBIDDEN');

  const token = await readSessionToken();
  if (!token) return jsonError(401, 'UNAUTHENTICATED');

  const url = `${backendBase()}/v1/${path.join('/')}${new URL(req.url).search}`;
  const hasBody = req.method !== 'GET';
  try {
    const r = await fetch(url, {
      method: req.method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(hasBody ? { 'content-type': 'application/json' } : {}),
      },
      ...(hasBody ? { body: await req.text() } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    const headers = new Headers({ 'cache-control': 'no-store' });
    for (const h of PASS_HEADERS) {
      const v = r.headers.get(h);
      if (v) headers.set(h, v);
    }
    return new Response(r.status === 204 ? null : await r.arrayBuffer(), { status: r.status, headers });
  } catch {
    return jsonError(502, 'UPSTREAM_UNAVAILABLE');
  }
};

export const GET = forward;
export const POST = forward;
export const PUT = forward;
