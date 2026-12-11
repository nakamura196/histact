'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { Link } from '@/i18n/routing';
import { FaArrowLeft, FaEdit, FaExternalLinkAlt, FaHistory } from 'react-icons/fa';
import { formatDateForDisplay } from '@/lib/dates';
import { shortIri } from '@/lib/rdf/display';
import { asLocale, classLabel as glossaryClassLabel, type Locale } from '@/lib/ui/glossary';
import { NS } from '@/lib/rdf/terms';
import { isDetailKind, resourceEditHref, resourceHistoryHref, resourceHref, type DetailKind } from '@/lib/store/links';

export type BrowseKind = DetailKind;

export const KIND_META: Record<BrowseKind, { treePath: string; root: string; newPath: string }> = {
  activity: { treePath: 'activity-hierarchy', root: `${NS.prov}Activity`, newPath: 'activities/new' },
  entity: { treePath: 'entity-hierarchy', root: `${NS.prov}Entity`, newPath: 'entities/new' },
  agent: { treePath: 'agent-hierarchy', root: `${NS.prov}Agent`, newPath: 'agents/new' },
};

export const isBrowseKind = isDetailKind;

/** Class name from the glossary (see src/lib/ui/glossary.ts). */
export const classLabel = (uri: string, locale: Locale = 'ja', projectLabel?: string | null) =>
  glossaryClassLabel(uri, locale, projectLabel);

/** Glossary locale of the current page. */
export const useGlossaryLocale = (): Locale => asLocale(useLocale());

/** Decode a dynamic route segment defensively (Next may pass it encoded). */
export function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string) => UUID_RE.test(v);

/** Dates are stored as lexical forms; "2019-07" must not become "2019年7月1日". */
/** Stored date values (xsd date types and EDTF) for the screen: see src/lib/dates/display.ts. */
export function formatDateLiteral(value: string | null | undefined, locale: Locale = 'ja'): string {
  return formatDateForDisplay(value, locale);
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center text-blue-600 dark:text-blue-400 hover:underline mb-6">
      <FaArrowLeft className="mr-2" />
      {children}
    </Link>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="bg-red-100 dark:bg-red-900/30 border border-red-400 dark:border-red-700 text-red-700 dark:text-red-200 px-4 py-3 rounded">
      {message}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="bg-gray-100 dark:bg-gray-800 rounded-lg p-8 text-center text-gray-600 dark:text-gray-400">
      {children}
    </div>
  );
}

/** Placeholder blocks shown while data loads (keeps the layout from jumping). */
export function SkeletonList({ rows = 4, className = 'h-24' }: { rows?: number; className?: string }) {
  const t = useTranslations('Browse');
  return (
    <div className="space-y-3 animate-pulse" aria-busy="true" aria-label={t('loading')}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`bg-gray-200 dark:bg-gray-700 rounded-lg ${className}`} />
      ))}
    </div>
  );
}

export function ResourceActions({
  projectId,
  kind,
  resourceId,
  size = 'md',
}: {
  projectId: string;
  kind: BrowseKind | null;
  resourceId: string;
  size?: 'sm' | 'md';
}) {
  const cls =
    size === 'sm'
      ? 'inline-flex items-center gap-1 px-3 min-h-11 sm:min-h-8 text-sm rounded border'
      : 'inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg border';
  const t = useTranslations('Browse');
  const edit = kind ? resourceEditHref(projectId, { id: resourceId, kind }) : null;
  return (
    <div className="flex flex-wrap gap-2">
      {edit && (
        <Link
          href={edit}
          className={`${cls} border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/30`}
        >
          <FaEdit aria-hidden /> {t('edit')}
        </Link>
      )}
      <Link
        href={resourceHistoryHref(projectId, { id: resourceId })}
        className={`${cls} border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700`}
      >
        <FaHistory aria-hidden /> {t('history')}
      </Link>
    </div>
  );
}

/** A property value: internal link, external link, or plain text. */
export function ValueLink({
  projectId,
  value,
  isUri,
  label,
  resourceId,
  kind,
  types,
}: {
  projectId: string;
  value: string;
  isUri: boolean;
  label: string | null;
  resourceId: string | null;
  kind: string | null;
  types: string[];
}) {
  const href = resourceId ? resourceHref(projectId, { id: resourceId, kind, types }) : null;
  const text = label || (isUri ? shortIri(value) : value);
  if (href) {
    return (
      // On phones the link gets vertical padding so it is a 44px touch target (U-33).
      <Link href={href} className="inline-block py-2.5 sm:py-0 text-blue-600 dark:text-blue-400 hover:underline">
        {text}
      </Link>
    );
  }
  if (isUri && /^https?:\/\//.test(value)) {
    return (
      <a
        href={value}
        target="_blank"
        rel="noopener noreferrer"
        className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 break-all py-2.5 sm:py-0"
      >
        {text}
        <FaExternalLinkAlt className="text-xs shrink-0" />
      </a>
    );
  }
  return <span className="break-words">{text}</span>;
}

export async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return body as T;
}

/**
 * GET a JSON API. `data`/`error` belong to the current `url`; `previous` keeps
 * the last successful response so lists can stay on screen while paging.
 */
export function useJson<T>(url: string | null) {
  const [state, setState] = useState<{ url: string | null; data: T | null; error: string | null }>({
    url: null,
    data: null,
    error: null,
  });
  const [previous, setPrevious] = useState<T | null>(null);
  useEffect(() => {
    if (!url) return;
    const ctrl = new AbortController();
    fetchJson<T>(url, ctrl.signal).then(
      (data) => {
        setState({ url, data, error: null });
        setPrevious(data);
      },
      (e: Error) => {
        if (e.name !== 'AbortError') setState({ url, data: null, error: e.message });
      }
    );
    return () => ctrl.abort();
  }, [url]);
  const current = state.url === url;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: url !== null && !current,
    previous,
  };
}
