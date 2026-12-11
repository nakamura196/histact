'use client';

import { useSession, signIn } from '@/lib/session-client';
import { useTranslations } from 'use-intl';
import { FaSignInAlt } from 'react-icons/fa';
import { UserMenu } from './UserMenu';

export function AuthButton() {
  const { data: session, status } = useSession();
  const t = useTranslations('Auth');

  if (status === 'loading') {
    return (
      <div className="flex items-center space-x-2">
        <div className="w-8 h-8 rounded-full bg-gray-200 dark:bg-gray-700 animate-pulse" />
      </div>
    );
  }

  if (session) {
    return <UserMenu />;
  }

  return (
    <button
      onClick={() => signIn('gakunin')}
      aria-label={t('signIn')}
      className="flex items-center space-x-2 px-4 min-h-11 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
    >
      <FaSignInAlt />
      <span className="hidden sm:inline">{t('signIn')}</span>
    </button>
  );
}
