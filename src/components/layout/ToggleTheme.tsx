'use client';

import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';
import { FiSun, FiMoon } from 'react-icons/fi';

const BASE =
  'min-w-11 min-h-11 inline-flex items-center justify-center gap-2 px-2 text-gray-600 dark:text-gray-300 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

export const ToggleTheme = ({ withLabel = false }: { withLabel?: boolean }) => {
  const t = useTranslations('SiteHeader');
  const [mounted, setMounted] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();

  useEffect(() => {
    setMounted(true); // eslint-disable-line react-hooks/set-state-in-effect -- hydration guard
  }, []);

  // The theme is unknown until mounted (SSR); keep the space without a label that could be wrong.
  if (!mounted) {
    return <span className={BASE} aria-hidden />;
  }

  const dark = resolvedTheme === 'dark';
  const label = dark ? t('toLightMode') : t('toDarkMode');
  return (
    <button type="button" onClick={() => setTheme(dark ? 'light' : 'dark')} className={`${BASE} cursor-pointer`} aria-label={label} title={label}>
      {dark ? <FiSun className="w-5 h-5" aria-hidden="true" /> : <FiMoon className="w-5 h-5" aria-hidden="true" />}
      {withLabel && <span className="text-sm">{label}</span>}
    </button>
  );
};
