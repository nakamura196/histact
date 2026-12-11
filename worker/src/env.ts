/** Bindings and variables of the HistAct worker (wrangler.jsonc, .dev.vars, `wrangler secret put`). */
export type Env = {
  ASSETS: Fetcher;
  /** Production: Hyperdrive in front of Supabase. Absent locally. */
  HYPERDRIVE?: Hyperdrive;
  /** Local / fallback: a plain Postgres URL (Supabase transaction pooler, or the docker DB). */
  DATABASE_URL?: string;
  /** Encrypts the session cookie. */
  SESSION_SECRET?: string;
  /** Public origin, e.g. https://histact.ldas.jp. The OAuth redirect URI is `${APP_URL}/api/auth/callback/gakunin`. */
  APP_URL?: string;
  GAKUNIN_CLIENT_ID?: string;
  GAKUNIN_CLIENT_SECRET?: string;
  GAKUNIN_OAUTH_ACCESS_TYPE?: string;
  OSF_SCOPE?: string;
  /** Override for the local mock RDM only (scripts/demo/mock-rdm.ts). */
  RDM_API_BASE?: string;
  RDM_AUTHORIZE_URL?: string;
  RDM_TOKEN_URL?: string;
  CRON_SECRET?: string;
  /** "1" enables POST /api/auth/dev-login (local demo only; refused unless RDM_API_BASE points at localhost). */
  DEV_LOGIN?: string;
};

export function sessionSecret(env: Env): string {
  const s = env.SESSION_SECRET;
  if (!s) throw new Error('SESSION_SECRET is not set');
  return s;
}

export function appUrl(env: Env, request: Request): string {
  return (env.APP_URL ?? new URL(request.url).origin).replace(/\/+$/, '');
}

export function databaseUrl(env: Env): string {
  const url = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;
  if (!url) throw new Error('No database: bind HYPERDRIVE or set DATABASE_URL');
  return url;
}
