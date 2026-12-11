/**
 * The login session in the browser. The session lives in an HttpOnly cookie
 * set by the worker (worker/src/auth/routes.ts); the page only sees
 * GET /api/auth/session.
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type Session = {
  user: { id: string; name?: string | null; email?: string | null };
  expires: string;
  accessTokenExpires?: number | null;
  error?: string | null;
};

type SessionState = {
  data: Session | null;
  status: 'loading' | 'authenticated' | 'unauthenticated';
  update: () => Promise<Session | null>;
};

const SessionContext = createContext<SessionState | null>(null);

async function fetchSession(): Promise<Session | null> {
  try {
    const res = await fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin' });
    const json = (await res.json()) as Partial<Session>;
    return json.user ? (json as Session) : null;
  } catch {
    return null;
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Session | null>(null);
  const [status, setStatus] = useState<SessionState['status']>('loading');
  const update = useCallback(async () => {
    const s = await fetchSession();
    setData(s);
    setStatus(s ? 'authenticated' : 'unauthenticated');
    return s;
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the session is only known after asking the worker
    update();
  }, [update]);
  return <SessionContext.Provider value={{ data, status, update }}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>');
  return ctx;
}

export function signIn(_provider?: string, opts?: { callbackUrl?: string }) {
  const callbackUrl = opts?.callbackUrl ?? window.location.href;
  window.location.assign(`/api/auth/signin/gakunin?callbackUrl=${encodeURIComponent(callbackUrl)}`);
}

export async function signOut(opts?: { callbackUrl?: string }) {
  await fetch('/api/auth/signout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  window.location.assign(opts?.callbackUrl ?? '/');
}
