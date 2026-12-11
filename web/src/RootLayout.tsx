/**
 * The root layout: providers, header, footer.
 * Rendered once per locale subtree (`/` = ja, `/en` = en).
 */
import { useEffect, useState } from 'react';
import { Outlet } from 'react-router';
import { ThemeProvider } from 'next-themes';
import { IntlProvider } from 'use-intl';
import { SessionProvider } from '@/lib/session-client';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import { AdvancedModeProvider } from '@/lib/ui/advanced-mode';
import { getMetadata } from '@/constants/metadata';
import type { AppLocale } from '@/i18n/routing';
import { loadMessages } from './i18n/messages';

export function RootLayout({ locale }: { locale: AppLocale }) {
  const [messages, setMessages] = useState<{ locale: AppLocale; data: Record<string, unknown> } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadMessages(locale).then((data) => {
      if (!cancelled) setMessages({ locale, data });
    });
    document.documentElement.lang = locale;
    document.title = getMetadata(locale).title.default;
    return () => {
      cancelled = true;
    };
  }, [locale]);

  if (!messages || messages.locale !== locale) return null;

  return (
    <SessionProvider>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
        <IntlProvider locale={locale} messages={messages.data} timeZone="Asia/Tokyo">
          <AdvancedModeProvider>
            <Header />
            <Outlet />
            <Footer />
          </AdvancedModeProvider>
        </IntlProvider>
      </ThemeProvider>
    </SessionProvider>
  );
}
