/**
 * DEMO / LOCAL ONLY. Print a session cookie value (cookie name `histact_session`)
 * for the demo user, sealed with the offline dev secret that
 * scripts/dev/worker-dev.zsh gives the worker. Only useful against the local worker.
 *
 *   npm run -s demo:cookie            # → value for the histact_session cookie
 */
import { pathToFileURL } from 'node:url';
import { seal, SESSION_COOKIE, type SessionData } from '../../worker/src/auth/session';

export const DEV_SESSION_SECRET = 'local-offline-only';
export { SESSION_COOKIE };

/** A sealed session for `id` (defaults: the demo user, RDM token valid for 8 hours). */
export function sessionCookie(over: Partial<SessionData> = {}): Promise<string> {
  const now = Date.now();
  const s: SessionData = {
    id: 'demouser',
    name: '史料 花子',
    email: null,
    accessToken: 'demo-token',
    accessTokenExpires: now + 8 * 3600_000,
    exp: now + 8 * 3600_000,
    ...over,
  };
  return seal(s, DEV_SESSION_SECRET);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  sessionCookie().then((t) => process.stdout.write(t));
}
