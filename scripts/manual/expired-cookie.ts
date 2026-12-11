/**
 * DEMO / LOCAL ONLY. Like scripts/demo/session-cookie.ts, but the GakuNin RDM
 * login inside the session has already expired, so the manual can show the
 * 「ログインの有効期限が切れました」 prompt.
 */
import { sessionCookie } from '../demo/session-cookie';

sessionCookie({ accessTokenExpires: Date.now() - 60_000, error: 'RefreshAccessTokenError' }).then((t) => process.stdout.write(t));
