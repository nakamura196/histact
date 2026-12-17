'use client';

import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { Link, usePathname } from '@/i18n/routing';
import { ToggleLanguage } from '@/components/layout/ToggleLanguage';
import { ToggleTheme } from '@/components/layout/ToggleTheme';
import { AuthButton } from '@/components/layout/AuthButton';
import { AdvancedToggle, SiteSettings } from '@/components/layout/SiteSettings';
import { FaBars, FaTimes } from 'react-icons/fa';

/** Project pages have their own menu (ProjectNav), which also carries the display settings. */
const isProjectPage = (pathname: string) => /^\/projects\/[^/]+/.test(pathname);

const Header = () => {
  const tCommon = useTranslations('Common');
  const t = useTranslations('SiteHeader');
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMenuOpen(false);
  }
  const ownMenu = !isProjectPage(pathname);

  return (
    <header className="relative min-h-14 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 flex items-center px-3 sm:px-6 justify-between gap-2">
      <Link href="/" className="hover:opacity-80 transition-opacity shrink-0 flex items-center min-h-11">
        <span className="text-lg sm:text-xl font-bold text-gray-900 dark:text-gray-100 leading-none">{tCommon('title')}</span>
      </Link>

      {/* Desktop */}
      <div className="hidden md:flex items-center gap-1 lg:gap-2">
        <Link
          href="/explore"
          className="inline-flex items-center min-h-11 px-3 rounded-md text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
        >
          {t('explore')}
        </Link>
        <AdvancedToggle compact />
        <ToggleTheme />
        <ToggleLanguage />
        <AuthButton />
      </div>

      {/* Narrow screens: a single labelled menu button */}
      <div className="flex md:hidden items-center gap-1">
        <AuthButton />
        {ownMenu && (
          <button
            type="button"
            onClick={() => setMenuOpen(!menuOpen)}
            className="inline-flex items-center gap-2 min-h-11 px-3 rounded-md text-sm text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700"
            aria-expanded={menuOpen}
            aria-controls="site-menu"
            aria-label={menuOpen ? t('closeMenu') : t('siteMenu')}
          >
            {menuOpen ? <FaTimes aria-hidden /> : <FaBars aria-hidden />}
            <span>{menuOpen ? t('close') : t('menu')}</span>
          </button>
        )}
      </div>

      {ownMenu && menuOpen && (
        <div
          id="site-menu"
          className="absolute top-full left-0 right-0 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 shadow-lg md:hidden z-50 p-3 space-y-2"
        >
          <Link
            href="/explore"
            className="flex items-center min-h-11 px-3 rounded-md text-sm font-medium text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            {t('explore')}
          </Link>
          <SiteSettings />
        </div>
      )}
    </header>
  );
};

export default Header;
