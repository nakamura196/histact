'use client';

import { useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { Link } from '@/i18n/routing';
import { EmptyState, ErrorBox, SkeletonList, useJson } from '@/components/projects/browse/shared';
import { resourceHref } from '@/lib/store/links';
import { CLASS_TERMS, asLocale, type Locale } from '@/lib/ui/glossary';
import { NS, localName } from '@/lib/rdf/terms';
import type { StructureItem, StructureResult } from '@/lib/store/structure';
import ProcessOverviewGraph from '@/components/projects/ProcessOverviewGraph';

type Tab = 'stage' | 'argument' | 'process';

/** Name of a class or a kind of relation: the glossary's word, else the local name. */
const termLabel = (iri: string, locale: Locale) => CLASS_TERMS[iri]?.[locale] ?? localName(iri);

const BADGE: Record<string, string> = {
  question: 'bg-amber-100 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200',
  finding: 'bg-blue-100 text-blue-900 dark:bg-blue-900/30 dark:text-blue-200',
  description: 'bg-green-100 text-green-900 dark:bg-green-900/30 dark:text-green-200',
  relation: 'bg-purple-100 text-purple-900 dark:bg-purple-900/30 dark:text-purple-200',
};
const badgeClass = (role: string) => `inline-block shrink-0 rounded px-1.5 py-0.5 text-xs ${BADGE[role] ?? 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200'}`;

export default function StructureView({ projectId }: { projectId: string }) {
  const t = useTranslations('Structure');
  const locale = asLocale(useLocale());
  const [tab, setTab] = useState<Tab>('stage');
  const { data, error, loading } = useJson<StructureResult>(`/api/projects/${encodeURIComponent(projectId)}/structure`);

  if (error) return <ErrorBox message={t('loadFailed')} />;
  if (loading || !data) return <SkeletonList rows={3} className="h-40" />;
  if (data.counts.activities === 0 && data.unplaced.length === 0 && data.counts.citedWorks === 0) return <EmptyState>{t('empty')}</EmptyState>;

  const c = data.counts;
  const tabs: Array<{ key: Tab; label: string }> = [
    { key: 'stage', label: t('tabStage') },
    { key: 'argument', label: t('tabArgument') },
    { key: 'process', label: t('tabProcess') },
  ];

  return (
    <div>
      <p className="mb-4 text-sm text-gray-700 dark:text-gray-300">
        {t('summary', { questions: c.questions, findings: c.findings, descriptions: c.descriptions, relations: c.relations, cited: c.citedWorks })}
      </p>
      <div role="tablist" aria-label={t('tabsLabel')} className="mb-5 flex gap-2 border-b border-gray-200 dark:border-gray-700">
        {tabs.map((x) => (
          <button
            key={x.key}
            role="tab"
            id={`structure-tab-${x.key}`}
            aria-selected={tab === x.key}
            aria-controls={`structure-panel-${x.key}`}
            onClick={() => setTab(x.key)}
            className={`min-h-11 px-4 -mb-px border-b-2 text-sm font-medium ${
              tab === x.key ? 'border-blue-600 text-blue-800 dark:border-blue-400 dark:text-blue-200' : 'border-transparent text-gray-700 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
            }`}
          >
            {x.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`structure-panel-${tab}`} aria-labelledby={`structure-tab-${tab}`}>
        {tab === 'stage' ? (
          <StageView projectId={projectId} data={data} locale={locale} />
        ) : tab === 'argument' ? (
          <ArgumentView projectId={projectId} data={data} locale={locale} />
        ) : (
          <ProcessOverviewGraph projectId={projectId} />
        )}
      </div>
    </div>
  );
}

function RecordLink({ projectId, id, kind, children }: { projectId: string; id: string; kind: 'activity' | 'entity'; children: ReactNode }) {
  return (
    <Link href={resourceHref(projectId, { id, kind })} className="text-blue-700 dark:text-blue-300 hover:underline">
      {children}
    </Link>
  );
}

function CitedList({ projectId, works, label }: { projectId: string; works: Array<{ id: string; label: string }>; label: string }) {
  if (works.length === 0) return null;
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer min-h-11 inline-flex items-center text-gray-700 dark:text-gray-300">{label}</summary>
      <ul className="mt-1 space-y-1 border-l border-gray-200 dark:border-gray-700 pl-3">
        {works.map((w) => (
          <li key={w.id} className="line-clamp-2">
            <RecordLink projectId={projectId} id={w.id} kind="entity">
              {w.label}
            </RecordLink>
          </li>
        ))}
      </ul>
    </details>
  );
}

function StageView({ projectId, data, locale }: { projectId: string; data: StructureResult; locale: Locale }) {
  const t = useTranslations('Structure');
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">{t('stageLead')}</p>
      <div className="relative left-1/2 w-[calc(100vw-2rem)] -translate-x-1/2 grid grid-flow-col auto-cols-[minmax(10.5rem,1fr)] items-start gap-3 overflow-x-auto pb-3">
        {data.stages.map((s) => (
          <section key={s.key} className="min-w-0 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3" aria-label={s.key === 'other' ? t('stageOther') : termLabel(s.key, locale)}>
            <h2 className="font-semibold text-gray-800 dark:text-gray-100">{s.key === 'other' ? t('stageOther') : termLabel(s.key, locale)}</h2>
            <p className="mb-2 text-xs text-gray-600 dark:text-gray-400">{t('activitiesCount', { count: s.activities.length })}</p>
            <ul className="space-y-3">
              {s.activities.map((a) => (
                <li key={a.id} className="rounded border border-gray-100 dark:border-gray-700 p-2">
                  <div className="text-sm font-medium">
                    <RecordLink projectId={projectId} id={a.id} kind="activity">
                      {a.label}
                    </RecordLink>
                  </div>
                  {a.outputs.length === 0 ? (
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('noOutputs')}</p>
                  ) : (
                    <ul className="mt-1 space-y-1">
                      {a.outputs.map((o) => (
                        // The badge sits above the title: side by side, the title was squeezed into a
                        // two-word-wide strip next to the badge in these narrow columns.
                        <li key={o.id} className="text-sm">
                          <span className={badgeClass(o.role)}>{termLabel(o.type, locale)}</span>
                          <span className="mt-0.5 line-clamp-3 [overflow-wrap:anywhere]">
                            <RecordLink projectId={projectId} id={o.id} kind="entity">
                              {o.label}
                            </RecordLink>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
            <CitedList projectId={projectId} works={s.cited} label={t('citedWorks', { count: s.cited.length })} />
          </section>
        ))}
      </div>
      {(data.unplaced.length > 0 || data.citedUnplaced.length > 0) && (
        <section className="mt-4">
          {data.unplaced.length > 0 && (
            <>
              <h2 className="font-semibold text-gray-800 dark:text-gray-100">{t('unplaced')}</h2>
              <ul className="mt-1 space-y-1 text-sm">
                {data.unplaced.map((o: StructureItem) => (
                  <li key={o.id} className="flex items-start gap-1.5">
                    <span className={badgeClass(o.role)}>{termLabel(o.type, locale)}</span>
                    <RecordLink projectId={projectId} id={o.id} kind="entity">
                      {o.label}
                    </RecordLink>
                  </li>
                ))}
              </ul>
            </>
          )}
          <CitedList projectId={projectId} works={data.citedUnplaced} label={`${t('citedUnplaced')}（${data.citedUnplaced.length}）`} />
        </section>
      )}
    </div>
  );
}

function ArgumentView({ projectId, data, locale }: { projectId: string; data: StructureResult; locale: Locale }) {
  const t = useTranslations('Structure');
  const findingById = new Map(data.findings.map((f) => [f.id, f]));
  const descById = new Map(data.descriptions.map((d) => [d.id, d]));
  const label = (id: string) => findingById.get(id)?.label ?? descById.get(id)?.label ?? id;

  /** What a description rests on: relations pointing at it, then findings it derives from that no relation covers. */
  function Basis({ id, trail }: { id: string; trail: string[] }) {
    const rels = data.relations.filter((r) => r.targetId === id && r.sourceId);
    const covered = new Set(rels.map((r) => r.sourceId));
    const extra = (descById.get(id)?.derivedFromIds ?? []).filter((f) => !covered.has(f));
    if (rels.length === 0 && extra.length === 0) return <p className="text-sm text-gray-500 dark:text-gray-400">{t('noBasis')}</p>;
    const node = (src: string, relLabel: string, relId: string | null) => {
      const isDesc = descById.has(src);
      const seen = trail.includes(src);
      return (
        <li key={`${relId ?? 'd'}-${src}`} className="text-sm">
          <div className="flex items-start gap-1.5">
            <span className={badgeClass('relation')}>{relLabel}</span>
            <span className={badgeClass(isDesc ? 'description' : 'finding')}>{termLabel(isDesc ? `${NS.hisrepo}HistoricalDescription` : `${NS.hisrepo}HistoricalKnowledge`, locale)}</span>
            <span className="min-w-0">
              <RecordLink projectId={projectId} id={src} kind="entity">
                {label(src)}
              </RecordLink>
              {relId && (
                <Link href={resourceHref(projectId, { id: relId, kind: 'entity' })} className="ml-2 text-xs text-gray-600 dark:text-gray-400 hover:underline">
                  {t('openRelation')}
                </Link>
              )}
            </span>
          </div>
          {isDesc && (seen ? <p className="ml-4 text-xs text-gray-500">{t('alreadyShown')}</p> : <div className="ml-4 mt-1 border-l border-gray-200 dark:border-gray-700 pl-3"><Basis id={src} trail={[...trail, src]} /></div>)}
        </li>
      );
    };
    return (
      <ul className="space-y-1.5">
        {rels.map((r) => node(r.sourceId!, r.kindOfRelation ? termLabel(r.kindOfRelation, locale) : t('relationKindNone'), r.id))}
        {extra.map((f) => node(f, t('derivedFrom'), null))}
      </ul>
    );
  }

  const list = (ids: string[], kind: 'entity') =>
    ids.length === 0 ? (
      <p className="text-sm text-gray-600 dark:text-gray-400">{t('none')}</p>
    ) : (
      <ul className="list-disc pl-5 space-y-1 text-sm">
        {ids.map((id) => (
          <li key={id}>
            <RecordLink projectId={projectId} id={id} kind={kind}>
              {label(id)}
            </RecordLink>
          </li>
        ))}
      </ul>
    );

  return (
    <div className="space-y-6">
      <p className="text-sm text-gray-600 dark:text-gray-400">{t('argumentLead')}</p>
      {data.questions.length === 0 && <EmptyState>{t('noQuestions')}</EmptyState>}
      {data.questions.map((q) => (
        <section key={q.id} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
          <h2 className="flex items-start gap-2 font-semibold text-gray-800 dark:text-gray-100">
            <span className={badgeClass('question')}>{termLabel(`${NS.hisrepo}Question`, locale)}</span>
            <RecordLink projectId={projectId} id={q.id} kind="entity">
              {q.label}
            </RecordLink>
          </h2>
          {q.descriptionIds.length === 0 && <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{t('noAnswer')}</p>}
          {q.descriptionIds.map((d) => (
            <div key={d} className="mt-3 ml-3 border-l-2 border-green-300 dark:border-green-700 pl-3">
              <div className="flex items-start gap-2 text-sm font-medium">
                <span className={badgeClass('description')}>{t('answeredBy')}</span>
                <RecordLink projectId={projectId} id={d} kind="entity">
                  {label(d)}
                </RecordLink>
              </div>
              <p className="mt-2 mb-1 text-xs text-gray-600 dark:text-gray-400">{t('basedOn')}</p>
              <Basis id={d} trail={[d]} />
            </div>
          ))}
        </section>
      ))}
      <section>
        <h2 className="font-semibold text-gray-800 dark:text-gray-100">{t('unanswered')}</h2>
        <p className="mb-1 text-xs text-gray-600 dark:text-gray-400">{t('unansweredHelp')}</p>
        {list(data.unansweredDescriptionIds, 'entity')}
      </section>
      <section>
        <h2 className="font-semibold text-gray-800 dark:text-gray-100">{t('unused')}</h2>
        <p className="mb-1 text-xs text-gray-600 dark:text-gray-400">{t('unusedHelp')}</p>
        {list(data.unusedFindingIds, 'entity')}
      </section>
    </div>
  );
}
