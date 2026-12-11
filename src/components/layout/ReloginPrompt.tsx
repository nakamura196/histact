'use client';

import { signIn } from '@/lib/session-client';
import { useTranslations } from 'use-intl';
import { FaSignInAlt } from 'react-icons/fa';
import { prepareForRelogin } from '@/components/resources/forms/draft';

/** `code` of a 401 JSON body from the API (see auth-helper.ts / rdm/client.ts). */
export type AuthProblem = 'session_expired' | 'token_expired' | 'unauthorized' | 'invalid_api_key';

/** The 401 problem of a response, or null when the response is not a 401. Does not consume `res`. */
export async function authProblemOf(res: Response): Promise<AuthProblem | null> {
  if (res.status !== 401) return null;
  const body = await res
    .clone()
    .json()
    .catch(() => null);
  const code = body?.code;
  return code === 'session_expired' || code === 'token_expired' || code === 'invalid_api_key' ? code : 'unauthorized';
}

/**
 * The 401 problem of a failed API call (an error with `status` and `body.code`, e.g. ApiError), or null.
 * Inside the app a plain 401 means the login ran out while the page was open, so it reads as session_expired.
 */
export function authProblemOfError(err: unknown): AuthProblem | null {
  if (!err || typeof err !== 'object' || (err as { status?: unknown }).status !== 401) return null;
  const code = (err as { body?: { code?: unknown }; code?: unknown }).body?.code ?? (err as { code?: unknown }).code;
  return code === 'token_expired' ? 'token_expired' : 'session_expired';
}

/**
 * Asks the user to sign in again instead of signing them out: the page stays
 * usable (read-only data is still shown) and sign-in returns to this URL.
 */
export function ReloginPrompt({ problem, draft = false, className = '' }: { problem: AuthProblem; /** On a form: say the input is put back after sign-in. */ draft?: boolean; className?: string }) {
  const t = useTranslations('Auth');
  const reason =
    problem === 'session_expired' ? t('reloginSessionExpired') : problem === 'token_expired' ? t('reloginTokenExpired') : t('reloginUnauthorized');
  return (
    <div
      role="alert"
      className={`flex flex-col sm:flex-row sm:items-center gap-3 justify-between border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-amber-900 dark:text-amber-100 rounded-lg px-4 py-3 ${className}`}
    >
      <div className="min-w-0">
        <p className="font-medium">{t('reloginTitle')}</p>
        <p className="text-sm">
          {reason} {draft ? t('reloginDraftHint') : t('reloginHint')}
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          // Open forms keep their unsaved input (forms/draft.ts) before the sign-in page replaces this one.
          prepareForRelogin();
          signIn('gakunin', { callbackUrl: window.location.href });
        }}
        className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm whitespace-nowrap"
      >
        <FaSignInAlt /> {t('relogin')}
      </button>
    </div>
  );
}
