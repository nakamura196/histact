'use client';

/**
 * A system timestamp for server components (and anywhere the first render
 * happens on the server): rendered after hydration so it is in the viewer's
 * own time zone. Client components that fetch their data in the browser can
 * call formatTimestamp directly.
 */
import { useSyncExternalStore } from 'react';
import { useLocale } from 'use-intl';
import { formatTimestamp } from '@/lib/dates/timestamp';

const subscribe = () => () => {};

export function Timestamp({ value, dateOnly }: { value: string | null | undefined; dateOnly?: boolean }) {
  const locale = useLocale();
  const inBrowser = useSyncExternalStore(subscribe, () => true, () => false);
  if (!value) return null;
  return (
    <time dateTime={value} suppressHydrationWarning>
      {inBrowser ? formatTimestamp(value, locale, { dateOnly }) : ''}
    </time>
  );
}
