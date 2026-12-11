'use client';

import { useId } from 'react';
import { useTranslations } from 'use-intl';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { ToggleTheme } from '@/components/layout/ToggleTheme';
import { ToggleLanguage } from '@/components/layout/ToggleLanguage';

/**
 * 詳しい表示 switch. `compact` shows the hint as a tooltip (desktop header);
 * otherwise the hint is written under the label (menus).
 */
export function AdvancedToggle({ compact = false }: { compact?: boolean }) {
  const t = useTranslations('SiteHeader');
  const { advanced, setAdvanced } = useAdvancedMode();
  const hintId = useId();
  return (
    <div className="flex items-center gap-2 min-w-0" title={compact ? t('advancedHint') : undefined}>
      <button
        type="button"
        role="switch"
        aria-checked={advanced}
        aria-describedby={hintId}
        onClick={() => setAdvanced(!advanced)}
        className="group inline-flex items-center gap-2 min-h-11 px-2 rounded-md text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <span
          aria-hidden
          className={`relative inline-block w-9 h-5 rounded-full transition-colors ${
            advanced ? 'bg-blue-600' : 'bg-gray-400 dark:bg-gray-500'
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
              advanced ? 'translate-x-4' : ''
            }`}
          />
        </span>
        <span className="whitespace-nowrap">{t('advanced')}</span>
      </button>
      <span id={hintId} className={compact ? 'sr-only' : 'text-xs text-gray-600 dark:text-gray-300'}>
        {t('advancedHint')}
      </span>
    </div>
  );
}

/** Display settings shown inside the (mobile) menus: detailed view, theme, language. */
export function SiteSettings() {
  const t = useTranslations('SiteHeader');
  return (
    <section aria-label={t('displaySettings')} className="space-y-1">
      <div className="px-3 pb-1 text-xs font-semibold tracking-wide text-gray-600 dark:text-gray-300">{t('displaySettings')}</div>
      <div className="px-1">
        <AdvancedToggle />
      </div>
      <div className="flex items-center gap-3 px-1">
        <ToggleTheme withLabel />
        <ToggleLanguage />
      </div>
    </section>
  );
}
