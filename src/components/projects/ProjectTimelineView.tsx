'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { Link, useRouter } from '@/i18n/routing';
import type { TimelineActivity } from '@/lib/store/queries';
import { dateEdge, formatDateWithText, formatYear } from '@/lib/dates';
import { resourceHref } from '@/lib/store/links';
import {
  EmptyState,
  ErrorBox,
  ResourceActions,
  SkeletonList,
  ValueLink,
  classLabel,
  useGlossaryLocale,
  useJson,
} from '@/components/projects/browse/shared';
import { KIND_TERMS, PERIOD_TERMS, PREDICATE_TERMS, UI_TERMS, type Locale } from '@/lib/ui/glossary';
import { NS } from '@/lib/rdf/terms';

type TimelineResponse = { activities: TimelineActivity[]; total: number; withDates: number; withoutDates: number };

const TYPE_COLORS: Record<string, string> = {
  Problematizing: '#ef4444',
  Collecting: '#8b5cf6',
  Interpreting: '#3b82f6',
  SourceEditing: '#ec4899',
  Extracting: '#10b981',
  Colligating: '#f59e0b',
  Narrating: '#06b6d4',
  Activity: '#6b7280',
};
const colorOf = (type: string) => TYPE_COLORS[type] ?? '#6b7280';

const MONTH = 30 * 24 * 60 * 60 * 1000;
const YEAR = 365.25 * 24 * 60 * 60 * 1000;
/** Records further apart than this start a new group in the period chooser. */
const GAP_YEARS = 30;

type TimelineEvent = { activity: TimelineActivity; start: Date; end: Date };
/** A run of records without a long gap, e.g. the 天保 records and the 2026 survey. */
type Period = { key: string; start: number; end: number; count: number; name: string; years: string };

/** 1830〜1844年, 前27年〜後14年 (years are astronomical: 0 = 1 BC). */
function yearsText(from: number, to: number, locale: Locale): string {
  if (from === to) return formatYear(from, locale);
  if (from >= 100) return locale === 'en' ? `${from}–${to}` : `${from}〜${to}年`;
  const crosses = from <= 0 && to > 0;
  return `${formatYear(from, locale)}${locale === 'en' ? '–' : '〜'}${formatYear(to, locale, crosses)}`;
}

/** Groups of records separated by at least GAP_YEARS, in time order, named by period (江戸時代, 現代 …). */
function groupPeriods(events: TimelineEvent[], locale: Locale): Period[] {
  const sorted = [...events].sort((a, b) => a.start.getTime() - b.start.getTime());
  const groups: Array<{ start: number; end: number; count: number }> = [];
  for (const e of sorted) {
    const last = groups[groups.length - 1];
    if (last && e.start.getTime() - last.end <= GAP_YEARS * YEAR) {
      last.end = Math.max(last.end, e.end.getTime());
      last.count++;
    } else {
      groups.push({ start: e.start.getTime(), end: e.end.getTime(), count: 1 });
    }
  }
  return groups.map((g) => {
    const from = new Date(g.start).getUTCFullYear();
    const to = new Date(g.end - 1).getUTCFullYear();
    const names = PERIOD_TERMS.filter((p) => p.from <= to && p.to > from).map((p) => p[locale]);
    return { ...g, key: `${g.start}`, name: names.join(locale === 'en' ? ' / ' : '・'), years: yearsText(from, Math.max(from, to), locale) };
  });
}

/** Window that shows [start, end] with a little room on both sides (at least three months). */
function windowFor(start: number, end: number): { start: Date; end: Date } {
  const span = Math.max(end - start, 3 * MONTH);
  const mid = (start + end) / 2;
  const half = (span * 1.1) / 2;
  return { start: new Date(mid - half), end: new Date(mid + half) };
}

/**
 * Stored date values: xsd date types and EDTF (1834~, 1830/1844, 183X, -0043).
 * `edge` picks the start or end of a period so ranges draw as bars.
 */
const parseDate = (value: string | null, edge: 'start' | 'end' = 'start') => dateEdge(value, edge);

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** vis-timeline's default axis formats (TimeStep.FORMAT), used through the functions below. */
const MINOR_FORMATS: Record<string, string> = { millisecond: 'SSS', second: 's', minute: 'HH:mm', hour: 'HH:mm', weekday: 'ddd D', day: 'D', week: 'w', month: 'MMM', year: 'YYYY' };
const MAJOR_FORMATS: Record<string, string> = { millisecond: 'HH:mm:ss', second: 'D MMMM HH:mm', minute: 'ddd D MMMM', hour: 'ddd D MMMM', weekday: 'MMMM YYYY', day: 'MMMM YYYY', week: 'MMMM YYYY', month: 'YYYY', year: '' };
type AxisMoment = { year(): number; date(): number; weekday(): number; format(f: string): string };

/**
 * Axis labels that write years before AD 100 as 前44 / 後14 (44 BC / AD 14) instead of
 * moment's "-0043" / "0014". Other years keep the default formats.
 */
function axisLabels(formats: Record<string, string>, locale: Locale) {
  return (date: Date, scale: string): string => {
    const m = date as unknown as AxisMoment;
    const fmt = formats[scale] ?? '';
    if (!fmt) return '';
    if (formats === MINOR_FORMATS && scale === 'week' && m.date() === 1 && m.weekday() !== 0) return '';
    const y = m.year();
    if (y >= 100 || !fmt.includes('YYYY')) return m.format(fmt);
    const year = locale === 'en' ? formatYear(y, 'en') : formatYear(y, 'ja').replace(/年$/, '');
    return m.format(fmt.replace('YYYY', `[${year}]`));
  };
}

/** Narrow screens start with the table: bar titles do not fit on a phone. */
const NARROW_QUERY = '(max-width: 639px)';

/** 天保5年（1834年） 〜 …: the dates as written, with the reading used for ordering. */
function periodText(a: TimelineActivity, locale: Locale): string {
  const start = a.startTime ? formatDateWithText(a.startTime, a.startText, locale) : '';
  const end = a.endTime && a.endTime !== a.startTime ? formatDateWithText(a.endTime, a.endText, locale) : '';
  return end ? `${start} 〜 ${end}` : start;
}

/** Period chooser button. */
const periodClass = (active: boolean) =>
  `min-h-11 px-3 rounded-full border text-sm transition-colors ${
    active
      ? 'border-blue-700 bg-blue-700 text-white dark:border-blue-500 dark:bg-blue-600'
      : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-700'
  }`;

export default function ProjectTimelineView({ projectId }: { projectId: string }) {
  const t = useTranslations('Timeline');
  const locale = useGlossaryLocale();
  const timelineRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { data, error } = useJson<TimelineResponse>(`/api/projects/${projectId}/timeline`);
  // Nothing depending on this renders before the data arrives (client-only), so reading window here is safe.
  const [viewMode, setViewMode] = useState<'timeline' | 'table'>(() =>
    typeof window !== 'undefined' && window.matchMedia(NARROW_QUERY).matches ? 'table' : 'timeline'
  );
  const typeName = (a: TimelineActivity) => classLabel(a.typeUri, locale, a.typeLabel);
  const agentsName = PREDICATE_TERMS[`${NS.prov}wasAssociatedWith`][locale];

  const events = useMemo<TimelineEvent[]>(
    () =>
      (data?.activities ?? []).flatMap((a) => {
        const start = parseDate(a.startTime) ?? parseDate(a.endTime);
        if (!start) return [];
        // A start without a day (1834, 1834-05, 1830/1844, 183X) covers its whole year / month / range.
        let end = parseDate(a.endTime, 'end') ?? (a.startTime && !/^-?\d{4}-\d{2}-\d{2}/.test(a.startTime) ? parseDate(a.startTime, 'end') : null);
        // Minimum one month so short activities stay visible.
        if (!end || end.getTime() - start.getTime() < MONTH) end = new Date(start.getTime() + MONTH);
        return [{ activity: a, start, end }];
      }),
    [data]
  );

  const periods = useMemo(() => groupPeriods(events, locale), [events, locale]);
  const extent = useMemo(
    () => (events.length ? { start: Math.min(...events.map((e) => e.start.getTime())), end: Math.max(...events.map((e) => e.end.getTime())) } : null),
    [events]
  );
  /** Key of the chosen period or 'all'; undefined before any choice; null after the reader zoomed or dragged. */
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const [emptyWindow, setEmptyWindow] = useState(false);
  const timelineApi = useRef<{ setWindow: (start: Date, end: Date, opts?: { animation?: boolean }) => void } | null>(null);
  // Open on the busiest period when the records are far apart (天保 and 2026), else on all of them.
  const initialPeriod = periods.length > 1 ? periods.reduce((a, b) => (b.count > a.count ? b : a)) : null;
  const activeKey = chosen === undefined ? (initialPeriod?.key ?? 'all') : chosen;

  const showPeriod = (key: string) => {
    const target = key === 'all' ? extent : periods.find((p) => p.key === key);
    if (!target) return;
    const w = windowFor(target.start, target.end);
    timelineApi.current?.setWindow(w.start, w.end, { animation: true });
    setChosen(key);
  };

  const types = useMemo(() => {
    const byType = new Map<string, TimelineActivity>();
    for (const a of data?.activities ?? []) if (!byType.has(a.type)) byType.set(a.type, a);
    return [...byType.values()];
  }, [data]);

  useEffect(() => {
    if (viewMode !== 'timeline' || events.length === 0 || !timelineRef.current) return;
    let disposed = false;
    let timeline: { destroy: () => void } | null = null;
    const byId = new Map(events.map(({ activity: a }) => [a.resourceId, a]));
    const first = initialPeriod ?? extent;
    const initial = first ? windowFor(first.start, first.end) : null;
    const fullSpan = extent ? extent.end - extent.start : 0;
    (async () => {
      const { Timeline } = await import('vis-timeline/standalone');
      const { DataSet } = await import('vis-data');
      if (disposed || !timelineRef.current) return;
      // A bar too short for its title (1833年頃 in a 15-year view) is drawn as a dot with the title beside it,
      // so the title is readable and the stacking leaves room for it. Re-decided whenever the view changes.
      const shape = new Map<string, 'range' | 'point'>();
      const shapeFor = (ev: TimelineEvent, from: number, to: number): 'range' | 'point' => {
        const width = timelineRef.current?.clientWidth ?? 0;
        if (!width || to <= from) return 'range';
        const barPx = ((ev.end.getTime() - ev.start.getTime()) / (to - from)) * width;
        return barPx < ev.activity.label.length * 14 + 20 ? 'point' : 'range';
      };
      const itemStyle = (a: TimelineActivity, type: 'range' | 'point') =>
        type === 'range'
          ? `background-color: ${colorOf(a.type)}; border-color: ${colorOf(a.type)}; color: white;`
          : `--tl-color: ${colorOf(a.type)};`;
      const items = new DataSet(
        events.map((ev) => {
          const { activity: a, start, end } = ev;
          const type = initial ? shapeFor(ev, initial.start.getTime(), initial.end.getTime()) : 'range';
          shape.set(a.resourceId, type);
          return {
          id: a.resourceId,
          content: escapeHtml(a.label),
          start,
          end: type === 'range' ? end : undefined,
          className: type === 'point' ? 'tl-short' : undefined,
          type,
          title: [
            a.label,
            `${UI_TERMS.kindOfRecord[locale]}: ${typeName(a)}`,
            a.agents.length ? `${agentsName}: ${a.agents.map((g) => g.label ?? g.value).join(locale === 'ja' ? '、' : ', ')}` : null,
            `${UI_TERMS.period[locale]}: ${periodText(a, locale)}`,
          ]
            .filter((line): line is string => Boolean(line))
            .map(escapeHtml)
            .join('<br>'),
          style: itemStyle(a, type),
          };
        })
      );
      const tl = new Timeline(timelineRef.current, items, {
        width: '100%',
        height: '500px',
        margin: { item: 10, axis: 20 },
        zoomMin: MONTH,
        // Allow zooming out to every record at once (1834 and 2026 together), never less than 10 years.
        zoomMax: Math.max(10 * YEAR, fullSpan * 1.5),
        ...(initial ? { start: initial.start, end: initial.end } : {}),
        // Axis labels in the page language, not the browser's.
        locale: locale === 'en' ? 'en' : 'ja',
        format: { minorLabels: axisLabels(MINOR_FORMATS, locale), majorLabels: axisLabels(MAJOR_FORMATS, locale) },
        orientation: 'top',
        stack: true,
        showCurrentTime: false,
        tooltip: { followMouse: true, overflowMethod: 'cap' as const },
      });
      // Clicking a bar opens the activity page.
      tl.on('select', ({ items: selected }: { items: string[] }) => {
        const a = selected[0] ? byId.get(selected[0]) : undefined;
        const href = a && resourceHref(projectId, { id: a.resourceId, kind: 'activity', types: a.types }, { from: 'timeline' });
        if (href) router.push(href);
      });
      // Tell the reader when the visible range has no bars (instead of an empty chart).
      tl.on('rangechanged', ({ start, end, byUser }: { start: Date; end: Date; byUser: boolean }) => {
        const s = start.getTime();
        const e = end.getTime();
        setEmptyWindow(!events.some((ev) => ev.start.getTime() <= e && ev.end.getTime() >= s));
        const changed = events.flatMap((ev) => {
          const type = shapeFor(ev, s, e);
          if (shape.get(ev.activity.resourceId) === type) return [];
          shape.set(ev.activity.resourceId, type);
          return [{ id: ev.activity.resourceId, type, start: ev.start, end: type === 'range' ? ev.end : undefined, className: type === 'point' ? 'tl-short' : '', style: itemStyle(ev.activity, type) }];
        });
        if (changed.length) items.update(changed);
        if (byUser) setChosen(null);
      });
      timelineApi.current = tl;
      timeline = tl;
    })();
    return () => {
      disposed = true;
      timelineApi.current = null;
      timeline?.destroy();
    };
    // typeName / agentsName only depend on locale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, viewMode, projectId, router, locale]);

  if (error) return <ErrorBox message={`${t('loadFailed')} ${error}`} />;
  if (!data) return <SkeletonList rows={1} className="h-[500px]" />;

  if (data.total === 0) {
    return (
      <EmptyState>
        {t('empty')}
        <Link href={`/projects/${projectId}/activities/new`} className="ml-1 text-blue-700 dark:text-blue-300 hover:underline">
          {t('newActivity', { kind: KIND_TERMS.activity.one[locale] })}
        </Link>
      </EmptyState>
    );
  }

  const tabClass = (active: boolean) =>
    `flex-1 sm:flex-none px-3 sm:px-4 min-h-11 rounded-lg font-semibold text-sm transition-colors ${
      active
        ? 'bg-blue-700 text-white'
        : 'bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-600'
    }`;

  return (
    <div className="space-y-6">
      <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <p className="text-sm text-blue-950 dark:text-blue-50">
            {t('summary', {
              kind: KIND_TERMS.activity[locale],
              total: UI_TERMS.count[locale](data.total),
              withDates: data.withDates,
              withoutDates: data.withoutDates,
            })}
          </p>
          <div className="flex gap-2 w-full sm:w-auto" role="group" aria-label={t('viewMode')}>
            <button type="button" aria-pressed={viewMode === 'timeline'} onClick={() => setViewMode('timeline')} className={tabClass(viewMode === 'timeline')}>
              {t('chart')}
            </button>
            <button type="button" aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')} className={tabClass(viewMode === 'table')}>
              {t('table')}
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 sm:gap-4 p-3 sm:p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
        {types.map((a) => (
          <div key={a.type} className="flex items-center gap-2">
            <div className="w-3 h-3 sm:w-4 sm:h-4 rounded shrink-0" style={{ backgroundColor: colorOf(a.type) }} />
            <span className="text-sm text-gray-800 dark:text-gray-200">{typeName(a)}</span>
          </div>
        ))}
      </div>

      {viewMode === 'timeline' && (
        <>
          {events.length === 0 ? (
            <EmptyState>{t('noDates')}</EmptyState>
          ) : (
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-4">
              {periods.length > 1 && (
                <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label={t('periodChooser')}>
                  <span className="text-sm text-gray-700 dark:text-gray-300 mr-1">{t('periodChooser')}</span>
                  {periods.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      aria-pressed={activeKey === p.key}
                      onClick={() => showPeriod(p.key)}
                      className={periodClass(activeKey === p.key)}
                    >
                      {t('periodOption', { name: p.name, years: p.years, count: p.count })}
                    </button>
                  ))}
                  <button type="button" aria-pressed={activeKey === 'all'} onClick={() => showPeriod('all')} className={periodClass(activeKey === 'all')}>
                    {t('periodAll', { count: events.length })}
                  </button>
                </div>
              )}
              <p className="mb-2 text-sm text-gray-700 dark:text-gray-300">{t('hint')}</p>
              {emptyWindow && (
                <div role="status" className="mb-2 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-sm text-amber-900 dark:text-amber-100">
                  {t('nothingInRange')}
                  <button type="button" onClick={() => showPeriod('all')} className="min-h-11 px-3 rounded-lg border border-amber-500 hover:bg-amber-100 dark:hover:bg-amber-900/40">
                    {t('showAll')}
                  </button>
                </div>
              )}
              <div ref={timelineRef} className="timeline-container" />
              {data.withoutDates > 0 && (
                <p className="mt-3 text-sm text-gray-700 dark:text-gray-300">{t('withoutDatesInTable', { count: data.withoutDates })}</p>
              )}
            </div>
          )}
        </>
      )}

      {viewMode === 'table' && (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full sm:min-w-[720px]">
              <caption className="sr-only">{UI_TERMS.timeline[locale]}</caption>
              <thead className="bg-gray-100 dark:bg-gray-700">
                <tr>
                  {[PREDICATE_TERMS[`${NS.rdfs}label`][locale], UI_TERMS.kindOfRecord[locale], UI_TERMS.period[locale], agentsName].map((h, i) => (
                    <th
                      key={i}
                      className={`px-3 sm:px-4 py-3 text-left text-sm font-semibold text-gray-800 dark:text-gray-200 ${i >= 3 ? 'hidden sm:table-cell' : ''}`}
                    >
                      {h}
                    </th>
                  ))}
                  <th className="hidden sm:table-cell">
                    <span className="sr-only">{t('actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {data.activities.map((a) => (
                  <tr key={a.resourceId} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                    <td className="px-3 sm:px-4 py-3 text-sm">
                      <Link
                        href={resourceHref(projectId, { id: a.resourceId, kind: 'activity', types: a.types }, { from: 'timeline' })}
                        className="inline-block py-3 sm:py-0 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                      >
                        {a.label}
                      </Link>
                    </td>
                    <td className="px-3 sm:px-4 py-3 text-sm">
                      <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded shrink-0" style={{ backgroundColor: colorOf(a.type) }} />
                        <span className="text-gray-800 dark:text-gray-200">{typeName(a)}</span>
                      </div>
                    </td>
                    <td className="px-3 sm:px-4 py-3 text-sm text-gray-800 dark:text-gray-200 sm:whitespace-nowrap">
                      {a.hasDates ? (
                        periodText(a, locale)
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300">
                          {t('noDate')}
                        </span>
                      )}
                    </td>
                    <td className="hidden sm:table-cell px-3 sm:px-4 py-3 text-sm text-gray-800 dark:text-gray-200">
                      {a.agents.map((g, i) => (
                        <span key={`${g.value}-${i}`}>
                          {i > 0 && '、'}
                          <ValueLink projectId={projectId} {...g} />
                        </span>
                      ))}
                    </td>
                    <td className="hidden sm:table-cell px-3 sm:px-4 py-3">
                      <ResourceActions projectId={projectId} kind="activity" resourceId={a.resourceId} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
