import { useTranslations } from 'use-intl';
import { Link } from '@/i18n/routing';

export default function Footer() {
  const t = useTranslations('Footer');
  const tCommon = useTranslations('Common');

  return (
    <footer className="bg-gray-100 dark:bg-gray-800 pt-10 pb-8">
      <div className="container mx-auto px-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
          <div>
            <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2">{tCommon('title')}</h2>
            <p className="text-gray-700 dark:text-gray-300">{tCommon('description')}</p>
          </div>
          <nav aria-label={t('linksLabel')}>
            <ul className="space-y-1">
              <li>
                <Link
                  href="/about"
                  className="inline-flex items-center min-h-11 text-gray-700 dark:text-gray-300 hover:text-blue-700 dark:hover:text-blue-300 underline"
                >
                  {t('about')}
                </Link>
              </li>
            </ul>
          </nav>
        </div>

        <div className="pt-6 border-t border-gray-300 dark:border-gray-700 text-center">
          <p className="text-gray-700 dark:text-gray-300 text-sm">{t('copyright')}</p>
        </div>
      </div>
    </footer>
  );
}
