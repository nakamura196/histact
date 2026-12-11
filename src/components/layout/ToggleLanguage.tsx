'use client';

import { useLocale, useTranslations } from 'use-intl';
import { routing, usePathname, useRouter } from '@/i18n/routing';

export const ToggleLanguage = () => {
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations('SiteHeader');
  const locale = useLocale();

  return (
    <div className="flex items-center gap-2 min-w-0">
      {routing.locales
        .filter((loc) => loc !== locale)
        .map((loc) => (
          <button
            key={loc}
            type="button"
            lang={loc}
            className="min-h-11 px-2 text-sm font-medium text-gray-700 dark:text-gray-200 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            onClick={() => {
              // Keep the query (search words, filters). Read at click time: no Suspense needed in the header.
              router.push(`${pathname}${window.location.search}`, { locale: loc });
            }}
          >
            {t(`language.${loc}`)}
          </button>
        ))}
    </div>
  );
};
