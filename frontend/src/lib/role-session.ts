// Server-side helpers for the BFF (T094). The session JWT lives only in an HttpOnly cookie; browser JavaScript never sees it.
import { cookies } from 'next/headers';

export const SESSION_COOKIE = 'cv_session';
export const SESSION_MAX_AGE_SECONDS = 8 * 3600;

/** The backend is reached over loopback only. */
export const backendBase = (): string => process.env.BACKEND_URL ?? 'http://127.0.0.1:4000';

export const sessionCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: '/',
  maxAge: SESSION_MAX_AGE_SECONDS,
} as const;

export const readSessionToken = async (): Promise<string | undefined> =>
  (await cookies()).get(SESSION_COOKIE)?.value;

/** Same-origin check for state-changing BFF calls (defence in depth on top of SameSite=Strict). */
export const sameOrigin = (req: Request): boolean => {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.get('host');
  } catch {
    return false;
  }
};

export const jsonError = (status: number, error: string): Response =>
  Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });
