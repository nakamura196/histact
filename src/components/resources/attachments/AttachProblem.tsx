'use client';

import { signIn } from '@/lib/session-client';
import { useTranslations } from 'use-intl';
import { FaSignInAlt } from 'react-icons/fa';
import { ReloginPrompt, type AuthProblem } from '@/components/layout/ReloginPrompt';
import { AttachError } from './api';

const AUTH_CODES: AuthProblem[] = ['session_expired', 'token_expired', 'invalid_api_key'];

/** Error of an attach / upload / unlink, with a sign-in button when the RDM login is missing. */
export default function AttachProblem({ error }: { error: unknown }) {
  const t = useTranslations('DetailAttach');
  if (error instanceof AttachError && error.status === 401) {
    const problem = AUTH_CODES.includes(error.code as AuthProblem) ? (error.code as AuthProblem) : 'unauthorized';
    return <ReloginPrompt problem={problem} />;
  }
  if (error instanceof AttachError && error.status === 403 && error.code === 'rdm_token_required') {
    return (
      <div role="alert" className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-amber-900 dark:text-amber-100 rounded-lg px-4 py-3">
        <p className="text-sm">{t('needSignIn')}</p>
        <SignInButton />
      </div>
    );
  }
  const message =
    error instanceof AttachError && error.code === 'network'
      ? t('errNetwork')
      : error instanceof AttachError && error.code === 'name_conflict'
        ? t('errNameConflict')
        : error instanceof AttachError && error.status === 403
          ? t('needWrite', { message: error.message })
          : error instanceof Error && error.message
            ? error.message
            : t('failed');
  return (
    <p role="alert" className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2">
      {message}
    </p>
  );
}

export function SignInButton({ label }: { label?: string }) {
  const t = useTranslations('DetailAttach');
  return (
    <button
      type="button"
      onClick={() => signIn('gakunin', { callbackUrl: window.location.href })}
      className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm whitespace-nowrap"
    >
      <FaSignInAlt aria-hidden /> {label ?? t('signIn')}
    </button>
  );
}
