'use client';

import { createContext, useContext } from 'react';
import { signIn } from '@/lib/session-client';
import { useTranslations } from 'use-intl';
import { FaExclamationTriangle, FaLock, FaSignInAlt } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import type { OSFNode } from '@/types/osf';

/**
 * Who may see a project is decided by the API (assertCanRead): the project
 * layout asks GET /api/projects/{id} once and shares the answer here, so pages
 * neither fire their data requests nor show edit buttons when they should not.
 */
export type ProjectAccessState =
  | { status: 'checking' }
  | { status: 'ok'; project: OSFNode | null; permissions: string[]; canWrite: boolean }
  /** 401: private project, not signed in (or the login expired). */
  | { status: 'signin'; code: string }
  /** 403: signed in, but GakuNin RDM does not show this project to the user. */
  | { status: 'forbidden' }
  | { status: 'notfound' }
  | { status: 'unavailable'; message: string | null };

export const ProjectAccessContext = createContext<ProjectAccessState>({ status: 'checking' });

export function useProjectAccess() {
  return useContext(ProjectAccessContext);
}

/** Map the GET /api/projects/{id} response to a state. Does not throw. */
export async function projectAccessFromResponse(res: Response): Promise<ProjectAccessState> {
  const body = await res.json().catch(() => null);
  if (res.ok) {
    const project: OSFNode | null = body?.data ?? null;
    const permissions: string[] = Array.isArray(body?.permissions) ? body.permissions : [];
    return { status: 'ok', project, permissions, canWrite: permissions.includes('write') };
  }
  if (res.status === 401) return { status: 'signin', code: String(body?.code ?? 'unauthorized') };
  if (res.status === 403) return { status: 'forbidden' };
  if (res.status === 404) return { status: 'notfound' };
  return { status: 'unavailable', message: typeof body?.error === 'string' ? body.error : null };
}

const panel =
  'max-w-xl mx-auto mt-10 bg-white dark:bg-gray-800 rounded-lg shadow dark:shadow-gray-900 border border-gray-200 dark:border-gray-700 p-6 text-center';

/** Full-page message shown instead of the project's pages. */
export function ProjectAccessGate({ state, onRetry }: { state: ProjectAccessState; onRetry: () => void }) {
  const t = useTranslations('ProjectAccess');
  if (state.status === 'ok') return null;
  if (state.status === 'checking') {
    return (
      <p role="status" className="container mx-auto px-4 py-10 text-center text-gray-600 dark:text-gray-400">
        {t('checking')}
      </p>
    );
  }

  const home = (
    <Link href="/projects" className="inline-flex items-center justify-center min-h-11 px-4 py-2 text-sm text-blue-700 dark:text-blue-300 hover:underline">
      {t('backToProjects')}
    </Link>
  );

  if (state.status === 'signin') {
    const expired = state.code === 'session_expired' || state.code === 'token_expired';
    return (
      <div className="px-4">
        <section className={panel} role="alert">
          <FaLock className="mx-auto text-3xl text-gray-500 dark:text-gray-400" aria-hidden />
          <h1 className="mt-3 text-xl font-bold text-gray-800 dark:text-gray-100">{t('signinTitle')}</h1>
          <p className="mt-2 text-gray-700 dark:text-gray-300">{expired ? t('signinExpired') : t('signinBody')}</p>
          <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => signIn('gakunin', { callbackUrl: window.location.href })}
              className="inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
            >
              <FaSignInAlt aria-hidden /> {t('signin')}
            </button>
            {home}
          </div>
        </section>
      </div>
    );
  }

  if (state.status === 'forbidden' || state.status === 'notfound') {
    return (
      <div className="px-4">
        <section className={panel} role="alert">
          <FaLock className="mx-auto text-3xl text-gray-500 dark:text-gray-400" aria-hidden />
          <h1 className="mt-3 text-xl font-bold text-gray-800 dark:text-gray-100">
            {state.status === 'forbidden' ? t('forbiddenTitle') : t('notFoundTitle')}
          </h1>
          <p className="mt-2 text-gray-700 dark:text-gray-300">{state.status === 'forbidden' ? t('forbiddenBody') : t('notFoundBody')}</p>
          <div className="mt-5">{home}</div>
        </section>
      </div>
    );
  }

  return (
    <div className="px-4">
      <section className={panel} role="alert">
        <FaExclamationTriangle className="mx-auto text-3xl text-amber-500" aria-hidden />
        <h1 className="mt-3 text-xl font-bold text-gray-800 dark:text-gray-100">{t('unavailableTitle')}</h1>
        <p className="mt-2 text-gray-700 dark:text-gray-300">{state.message ?? t('unavailableBody')}</p>
        <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-2">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center justify-center min-h-11 px-5 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
          >
            {t('retry')}
          </button>
          {home}
        </div>
      </section>
    </div>
  );
}

/**
 * False only when the layout has confirmed the user may read but not write.
 * While checking, or outside a project layout (e.g. previews), it stays true
 * and the API remains the final check.
 */
export function useCanWrite(): boolean {
  const access = useProjectAccess();
  return !(access.status === 'ok' && !access.canWrite);
}

/** Shown instead of an edit form when the user can only read the project. */
export function ReadOnlyNotice() {
  const t = useTranslations('ProjectAccess');
  return (
    <div role="status" className="rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 p-6 text-gray-800 dark:text-gray-100">
      <p className="flex items-center gap-2 font-semibold">
        <FaLock aria-hidden /> {t('readOnlyTitle')}
      </p>
      <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">{t('readOnlyBody')}</p>
    </div>
  );
}
