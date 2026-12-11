import type { MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { accessTokenNeedsRefresh, refreshAccessToken } from '@/lib/rdm/oauth';
import type { Env } from '../env';
import { sessionSecret } from '../env';
import { sessionScope } from '@/lib/session-scope';
import { SESSION_COOKIE, readSession, seal, type SessionData } from './session';

export function sessionCookieOptions(request: Request, maxAge: number) {
  return {
    path: '/',
    httpOnly: true,
    secure: new URL(request.url).protocol === 'https:',
    sameSite: 'Lax' as const,
    maxAge,
  };
}

export async function writeSession(c: Parameters<MiddlewareHandler<{ Bindings: Env }>>[0], s: SessionData) {
  const value = await seal(s, sessionSecret(c.env));
  setCookie(c, SESSION_COOKIE, value, sessionCookieOptions(c.req.raw, Math.max(0, Math.floor((s.exp - Date.now()) / 1000))));
}

/**
 * Decode the session cookie once per request and make it visible to shared
 * code (src/lib/session-scope.ts). An access token
 * close to expiry is refreshed here and the cookie rewritten; a failed refresh
 * is kept as `error` until the user signs in again.
 */
export const sessionMiddleware: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  let session = await readSession(getCookie(c, SESSION_COOKIE), sessionSecret(c.env));
  if (session && !session.error && accessTokenNeedsRefresh(session)) {
    session = { ...session, ...(await refreshAccessToken(session)) } as SessionData;
    await writeSession(c, session);
  }
  await sessionScope.run({ session }, () => next());
};
