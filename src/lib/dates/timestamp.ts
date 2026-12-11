/**
 * System timestamps (when a record was created, updated, deleted; when a file
 * or API key was used) — the one formatter for every screen.
 *
 *   ja: 2026年9月14日 11:56      en: September 14, 2026 at 11:56 AM
 *   dateOnly → 2026年9月14日      en: September 14, 2026
 *
 * Always in the viewer's own time zone (the browser's), never the server's.
 * Call it from client code that runs after data is fetched in the browser; do
 * not use next-intl's `format.dateTime` for these (it follows the server zone
 * unless one is configured).
 *
 * Historical dates (天保5年, 1834~) are not timestamps: see ./display.ts.
 */

const FORMATS = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: 'ja' | 'en', dateOnly: boolean): Intl.DateTimeFormat {
  const key = `${locale}|${dateOnly}`;
  let f = FORMATS.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'ja-JP', dateOnly ? { dateStyle: 'long' } : { dateStyle: 'long', timeStyle: 'short' });
    FORMATS.set(key, f);
  }
  return f;
}

/** `value`: an ISO string with a zone (as the API returns), a Date, or epoch ms. Unreadable input is returned as given. */
export function formatTimestamp(
  value: string | number | Date | null | undefined,
  locale: string = 'ja',
  opts: { dateOnly?: boolean; empty?: string } = {}
): string {
  if (value === null || value === undefined || value === '') return opts.empty ?? '-';
  if (typeof value === 'string' && !/^\d{4}-\d{2}-\d{2}(T|\s|$)/.test(value)) return value;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return formatter(locale === 'en' ? 'en' : 'ja', Boolean(opts.dateOnly)).format(d);
}
