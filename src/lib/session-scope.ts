import { AsyncLocalStorage } from 'node:async_hooks';

/** The decoded browser session (worker/src/auth/session.ts seals it into the cookie). */
export type SessionData = {
  id: string;
  name: string | null;
  email: string | null;
  accessToken?: string;
  refreshToken?: string;
  /** ms since epoch */
  accessTokenExpires?: number;
  error?: string;
  /** ms since epoch; the session itself ends here */
  exp: number;
};

/**
 * The signed-in session of the request being served, set by the session
 * middleware (worker/src/auth/middleware.ts), so that shared code which asks
 * "who is logged in?" (src/lib/auth-helper.ts) gets the answer.
 */
export const sessionScope = new AsyncLocalStorage<{ session: SessionData | null }>();

export function currentSession(): SessionData | null {
  return sessionScope.getStore()?.session ?? null;
}
