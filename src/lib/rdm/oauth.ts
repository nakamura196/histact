/**
 * GakuNin RDM OAuth (OSF CAS) token refresh.
 *
 * OSF CAS issues a refresh_token when the authorization request carries
 * `access_type=offline`. Access tokens live ~1 h; without a refresh token the
 * user must log in again, which the session callback surfaces as
 * `session.error = "AccessTokenExpired"`.
 */
/** The token fields of a session (src/lib/session-scope.ts) that a refresh reads and replaces. */
export type RdmTokenSet = {
  accessToken?: string;
  refreshToken?: string;
  /** Epoch ms. */
  accessTokenExpires?: number;
  error?: string;
};

export const RDM_TOKEN_URL = process.env.RDM_TOKEN_URL ?? 'https://accounts.rdm.nii.ac.jp/oauth2/token';
/** Refresh this long before the token actually expires. */
export const REFRESH_SKEW_MS = 60_000;

export type TokenErrorCode = 'AccessTokenExpired' | 'RefreshAccessTokenError';

export async function refreshAccessToken<T extends RdmTokenSet>(token: T, fetchImpl: typeof fetch = globalThis.fetch): Promise<T> {
  if (!token.refreshToken) return { ...token, error: 'AccessTokenExpired' satisfies TokenErrorCode };
  try {
    const res = await fetchImpl(RDM_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: token.refreshToken,
        client_id: process.env.GAKUNIN_CLIENT_ID ?? '',
        client_secret: process.env.GAKUNIN_CLIENT_SECRET ?? '',
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!res.ok || !json.access_token) throw new Error(`refresh failed: ${res.status}`);
    return {
      ...token,
      accessToken: json.access_token,
      // CAS may or may not rotate the refresh token; keep the old one otherwise.
      refreshToken: json.refresh_token ?? token.refreshToken,
      accessTokenExpires: json.expires_in ? Date.now() + json.expires_in * 1000 : undefined,
      error: undefined,
    };
  } catch (err) {
    console.error('GakuNin RDM token refresh failed:', err instanceof Error ? err.message : err);
    return { ...token, error: 'RefreshAccessTokenError' satisfies TokenErrorCode };
  }
}

/** True if the access token is known to be (about to be) expired. */
export function accessTokenNeedsRefresh(token: RdmTokenSet, now = Date.now()): boolean {
  return typeof token.accessTokenExpires === 'number' && now >= token.accessTokenExpires - REFRESH_SKEW_MS;
}
