/**
 * Messages: src/messages/<locale>/<area>.json.
 * Every file's top-level keys are namespaces and are merged.
 * Each locale is a separate chunk, loaded on demand.
 */
import type { AppLocale } from '@/i18n/routing';

type Messages = Record<string, unknown>;

const files = import.meta.glob<Messages>('../../../src/messages/*/*.json', { import: 'default' });
const cache = new Map<string, Promise<Messages>>();

export function loadMessages(locale: AppLocale): Promise<Messages> {
  let p = cache.get(locale);
  if (!p) {
    p = (async () => {
      const entries = Object.entries(files)
        .filter(([path]) => path.includes(`/messages/${locale}/`))
        .sort(([a], [b]) => a.localeCompare(b));
      const merged: Messages = {};
      for (const [path, load] of entries) {
        for (const [ns, value] of Object.entries(await load())) {
          if (ns in merged) throw new Error(`i18n namespace "${ns}" is defined twice (${path})`);
          merged[ns] = value;
        }
      }
      return merged;
    })();
    cache.set(locale, p);
  }
  return p;
}
