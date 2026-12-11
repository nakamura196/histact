/** The home page. The session comes from useSession(). */
import { useLocale, useTranslations } from 'use-intl';
import { useSession } from '@/lib/session-client';
import { Link } from '@/i18n/routing';
import Hero from '@/components/page/home/Hero';
import { ProjectList } from '@/components/ProjectList';
import { UI_TERMS, asLocale } from '@/lib/ui/glossary';

export default function HomePage() {
  const { status } = useSession();
  const t = useTranslations('HomePage');
  const locale = asLocale(useLocale());
  if (status === 'loading') return <main className="min-h-[80vh]" />;
  if (status === 'authenticated') {
    return (
      <main className="container mx-auto px-4 py-8">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">{UI_TERMS.myProjects[locale]}</h1>
        <p className="text-sm text-gray-700 dark:text-gray-300 mb-6">
          {t('signedInLead')}{' '}
          <Link href="/about" className="text-blue-700 dark:text-blue-300 underline">
            {t('aboutLink')}
          </Link>
        </p>
        <ProjectList compact />
      </main>
    );
  }
  return (
    <main>
      <Hero />
    </main>
  );
}
