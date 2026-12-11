import { useTranslations } from 'use-intl';
import { Link } from '@/i18n/routing';

export function NotFound() {
  const t = useTranslations('Common');
  return (
    <main className="container mx-auto px-4 py-16 min-h-[50vh]">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-4">404</h1>
      <Link href="/" className="text-blue-700 dark:text-blue-300 underline">
        {t('home')}
      </Link>
    </main>
  );
}

/** Temporary target for a route whose page is not ported yet (development only). */
export function NotPorted({ page }: { page: string }) {
  return (
    <main className="container mx-auto px-4 py-16 min-h-[50vh]">
      <p className="text-gray-700 dark:text-gray-300">Not ported yet: {page}</p>
    </main>
  );
}
