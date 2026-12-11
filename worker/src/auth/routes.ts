/**
 * GakuNin RDM OAuth (OSF CAS) login, replacing next-auth.
 *
 *   GET  /api/auth/signin/gakunin?callbackUrl=/en/projects   → 302 to RDM
 *   GET  /api/auth/callback/gakunin?code&state               → session cookie, 302 back
 *   GET  /api/auth/session                                   → public part of the session, {} when signed out
 *   POST /api/auth/signout                                   → clears the cookie
 *   GET  /api/auth/dev-login?callbackUrl=…                   → LOCAL DEMO ONLY (see devLoginAllowed)
 *
 * The callback path is the one next-auth used, so the OAuth app registered on
 * GakuNin RDM keeps working without re-registration.
 */
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { rememberUserName } from '@/lib/users/store';
import { appUrl, sessionSecret, type Env } from '../env';
import { currentSession } from '@/lib/session-scope';
import { sessionCookieOptions, writeSession } from './middleware';
import { SESSION_COOKIE, SESSION_MAX_AGE_S, seal, unseal, type SessionData } from './session';

const STATE_COOKIE = 'histact_oauth_state';
const DEFAULT_AUTHORIZE_URL = 'https://accounts.rdm.nii.ac.jp/oauth2/authorize';
const DEFAULT_TOKEN_URL = 'https://accounts.rdm.nii.ac.jp/oauth2/token';
const DEFAULT_API_BASE = 'https://api.rdm.nii.ac.jp/v2';

/** Only same-origin targets may be returned to (no open redirect). Absolute URLs on our origin become paths. */
function safeCallback(raw: string | undefined, origin?: string): string {
  if (!raw) return '/';
  if (origin && /^https?:\/\//.test(raw)) {
    try {
      const u = new URL(raw);
      return u.origin === origin ? `${u.pathname}${u.search}${u.hash}` : '/';
    } catch {
      return '/';
    }
  }
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/';
  return raw;
}

function devLoginAllowed(env: Env): boolean {
  if (env.DEV_LOGIN !== '1') return false;
  const base = env.RDM_API_BASE ?? '';
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(base);
}

export const authRoutes = new Hono<{ Bindings: Env }>();

authRoutes.get('/signin/gakunin', async (c) => {
  const env = c.env;
  if (!env.GAKUNIN_CLIENT_ID) return c.json({ error: 'GakuNin RDM login is not configured', code: 'not_configured' }, 503);
  const state = crypto.randomUUID();
  const callbackUrl = safeCallback(c.req.query('callbackUrl'), new URL(appUrl(env, c.req.raw)).origin);
  setCookie(c, STATE_COOKIE, await seal({ state, callbackUrl, at: Date.now() }, sessionSecret(env)), sessionCookieOptions(c.req.raw, 600));
  const url = new URL(env.RDM_AUTHORIZE_URL ?? DEFAULT_AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: env.GAKUNIN_CLIENT_ID,
    scope: env.OSF_SCOPE || 'osf.full_read osf.full_write',
    response_type: 'code',
    access_type: env.GAKUNIN_OAUTH_ACCESS_TYPE || 'online',
    redirect_uri: `${appUrl(env, c.req.raw)}/api/auth/callback/gakunin`,
    state,
  }).toString();
  return c.redirect(url.toString(), 302);
});

authRoutes.get('/callback/gakunin', async (c) => {
  const env = c.env;
  const secret = sessionSecret(env);
  const saved = await unseal<{ state: string; callbackUrl: string; at: number }>(getCookie(c, STATE_COOKIE) ?? '', secret);
  deleteCookie(c, STATE_COOKIE, { path: '/' });
  const code = c.req.query('code');
  if (!saved || !code || saved.state !== c.req.query('state') || Date.now() - saved.at > 600_000) {
    return c.redirect('/?authError=state', 302);
  }

  const tokenRes = await fetch(env.RDM_TOKEN_URL ?? DEFAULT_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GAKUNIN_CLIENT_ID ?? '',
      client_secret: env.GAKUNIN_CLIENT_SECRET ?? '',
      code,
      grant_type: 'authorization_code',
      redirect_uri: `${appUrl(env, c.req.raw)}/api/auth/callback/gakunin`,
    }),
  });
  const tokens = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number };
  if (!tokenRes.ok || !tokens.access_token) {
    console.error('GakuNin RDM token request failed:', tokenRes.status);
    return c.redirect('/?authError=token', 302);
  }

  const meRes = await fetch(`${(env.RDM_API_BASE ?? DEFAULT_API_BASE).replace(/\/+$/, '')}/users/me/`, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const me = (await meRes.json().catch(() => ({}))) as { data?: { id?: string; attributes?: { full_name?: string; email?: string } } };
  const id = me.data?.id;
  if (!meRes.ok || !id) return c.redirect('/?authError=profile', 302);
  const name = me.data?.attributes?.full_name ?? null;
  await rememberUserName(id, name);

  await writeSession(c, {
    id,
    name,
    email: me.data?.attributes?.email ?? null,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    accessTokenExpires: tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : undefined,
    exp: Date.now() + SESSION_MAX_AGE_S * 1000,
  });
  return c.redirect(safeCallback(saved.callbackUrl), 302);
});

authRoutes.get('/session', (c) => {
  const s = currentSession();
  c.header('Cache-Control', 'no-store');
  if (!s) return c.json({});
  return c.json({
    user: { id: s.id, name: s.name, email: s.email },
    expires: new Date(s.exp).toISOString(),
    accessTokenExpires: s.accessTokenExpires ?? null,
    error: s.error ?? null,
  });
});

authRoutes.post('/signout', (c) => {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

/** Signs in as the mock RDM's demo user. Only with DEV_LOGIN=1 and RDM_API_BASE on localhost. */
authRoutes.get('/dev-login', async (c) => {
  if (!devLoginAllowed(c.env)) return c.json({ error: 'Not found', code: 'not_found' }, 404);
  const s: SessionData = {
    id: 'demouser',
    name: '史料 花子',
    email: null,
    accessToken: 'demo-token',
    accessTokenExpires: Date.now() + SESSION_MAX_AGE_S * 1000,
    exp: Date.now() + SESSION_MAX_AGE_S * 1000,
  };
  await rememberUserName(s.id, s.name);
  await writeSession(c, s);
  return c.redirect(safeCallback(c.req.query('callbackUrl'), new URL(appUrl(c.env, c.req.raw)).origin), 302);
});
