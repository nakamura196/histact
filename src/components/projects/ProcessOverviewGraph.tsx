'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { FaExternalLinkAlt, FaPlay } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import { EmptyState, ErrorBox, SkeletonList, useJson } from '@/components/projects/browse/shared';
import type { NetworkEdge, NetworkNode } from '@/lib/store/queries';
import { resourceHref } from '@/lib/store/links';
import { CLASS_TERMS, asLocale, type Locale } from '@/lib/ui/glossary';
import { localName } from '@/lib/rdf/terms';
import {
  buildProcessGraph,
  traceFlowNeighborhood,
  type PlacedProcessNode,
  type ProcessLaneKey,
} from '@/lib/graph/process-graph';
import { deriveNotebookLinks } from '@/lib/notebook/binder';

type NetworkResponse = {
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  truncated: boolean;
  center: string | null;
};

const LANE_HEADER_KEYS: Record<ProcessLaneKey, string> = {
  sources: 'processLaneSources',
  problematizing: 'processLaneProblematizing',
  collecting: 'processLaneCollecting',
  extracting: 'processLaneExtracting',
  interpreting: 'processLaneInterpreting',
  narrating: 'processLaneNarrating',
  agents: 'processLaneAgents',
};

const LANE_ACCENT: Record<ProcessLaneKey, string> = {
  sources: '#0284c7',
  problematizing: '#d97706',
  collecting: '#059669',
  extracting: '#7c3aed',
  interpreting: '#2563eb',
  narrating: '#16a34a',
  agents: '#ea580c',
};

function shortLabel(text: string, max = 26): string {
  const chars = [...text.replace(/\s+/g, ' ').trim()];
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
}

function typeName(node: NetworkNode, locale: Locale): string {
  for (const iri of node.types) {
    const term = CLASS_TERMS[iri]?.[locale];
    if (term) return term;
  }
  return node.typeLabel || (node.types[0] ? localName(node.types[0]) : node.kind);
}

/**
 * Whole-project Process Overview Graph: renders the entire research workflow
 * from sources & research questions through collection, scripts/analysis, and
 * interpretation to narrative, with interactive upstream/downstream highlighting.
 */
export default function ProcessOverviewGraph({ projectId }: { projectId: string }) {
  const t = useTranslations('Structure');
  const locale = asLocale(useLocale());
  const { data, error, loading } = useJson<NetworkResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/activities/network?maxNodes=500&includeCitations=1`
  );

  // Default to hiding cited works when there are many so the core research flow stays legible.
  const [showCitedChoice, setShowCitedChoice] = useState<boolean | null>(null);
  const [showAgents, setShowAgents] = useState(true);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const citedTotal = useMemo(() => {
    if (!data) return 0;
    const probe = buildProcessGraph(data.nodes, data.edges, { showCited: false, showAgents: true });
    return probe.hiddenCitedCount;
  }, [data]);

  const agentTotal = useMemo(() => {
    if (!data) return 0;
    const probe = buildProcessGraph(data.nodes, data.edges, { showCited: true, showAgents: false });
    return probe.hiddenAgentCount;
  }, [data]);

  const showCited = showCitedChoice ?? citedTotal <= 15;

  const layout = useMemo(() => {
    if (!data) return null;
    return buildProcessGraph(data.nodes, data.edges, { showCited, showAgents, query });
  }, [data, showCited, showAgents, query]);

  const nodeById = useMemo(
    () => new Map((layout?.nodes ?? []).map((n) => [n.node.id, n])),
    [layout]
  );

  const effectiveSelected = selectedId && nodeById.has(selectedId) ? selectedId : null;

  const neighborhood = useMemo(() => {
    if (!layout || !effectiveSelected) return null;
    return traceFlowNeighborhood(layout.edges, effectiveSelected);
  }, [layout, effectiveSelected]);

  const selectedPlaced: PlacedProcessNode | null = effectiveSelected ? (nodeById.get(effectiveSelected) ?? null) : null;

  const selectedNotebookLinks = useMemo(() => {
    if (!selectedPlaced) return [];
    const n = selectedPlaced.node;
    return deriveNotebookLinks({
      urls: n.urls ?? [],
      types: n.types,
      version: n.version,
      label: n.label,
    });
  }, [selectedPlaced]);

  if (error) return <ErrorBox message={t('processLoadFailed')} />;
  if (loading || !data || !layout) return <SkeletonList rows={2} className="h-64" />;
  if (data.nodes.length === 0) return <EmptyState>{t('processEmpty')}</EmptyState>;

  const isHighlightedNode = (id: string) => {
    if (!effectiveSelected || !neighborhood) return true;
    return id === effectiveSelected || neighborhood.upstream.has(id) || neighborhood.downstream.has(id);
  };

  const isHighlightedEdge = (from: string, to: string) => {
    if (!effectiveSelected || !neighborhood) return false;
    const inChain = (x: string) => x === effectiveSelected || neighborhood.upstream.has(x) || neighborhood.downstream.has(x);
    return inChain(from) && inChain(to);
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-400">
        {t('processLead')}
        {data.truncated && <span className="ml-1 text-amber-700 dark:text-amber-300">{t('processTruncated')}</span>}
      </p>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 p-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('processSearchPlaceholder')}
          aria-label={t('processSearchPlaceholder')}
          className="min-h-10 w-64 max-w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 text-sm text-gray-900 dark:text-gray-100"
        />
        {citedTotal > 0 && (
          <label className="inline-flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 cursor-pointer">
            <input
              type="checkbox"
              checked={showCited}
              onChange={(e) => setShowCitedChoice(e.target.checked)}
              className="h-4 w-4 rounded border-gray-300"
            />
            <span>{t('processShowCited', { count: citedTotal })}</span>
          </label>
        )}
        {agentTotal > 0 && (
          <label className="inline-flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 cursor-pointer">
            <input
              type="checkbox"
              checked={showAgents}
              onChange={(e) => setShowAgents(e.target.checked)}
              className="h-4 w-4 rounded border-gray-300"
            />
            <span>{t('processShowAgents', { count: agentTotal })}</span>
          </label>
        )}
        <span className="ml-auto text-xs text-gray-600 dark:text-gray-400">
          {t('processSummary', { nodes: layout.nodes.length, edges: layout.edges.length })}
        </span>
      </div>

      {/* Selected node inspector */}
      {selectedPlaced && neighborhood && (
        <div
          className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-900/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          data-testid="process-inspector"
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-block rounded px-2 py-0.5 text-xs font-medium text-white"
                style={{ backgroundColor: LANE_ACCENT[selectedPlaced.lane] }}
              >
                {typeName(selectedPlaced.node, locale)}
              </span>
              <h3 className="font-semibold text-gray-900 dark:text-gray-100 break-words">
                {selectedPlaced.node.label}
              </h3>
            </div>
            <p className="mt-1 text-xs text-gray-700 dark:text-gray-300 flex flex-wrap gap-4">
              <span>{t('processUpstream', { count: neighborhood.upstream.size })}</span>
              <span>{t('processDownstream', { count: neighborhood.downstream.size })}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href={resourceHref(projectId, {
                id: selectedPlaced.node.resourceId,
                kind: selectedPlaced.node.kind,
                types: selectedPlaced.node.types,
              })}
              className="inline-flex items-center min-h-10 px-3 rounded-md bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
            >
              {t('processOpenRecord')}
            </Link>
            {selectedNotebookLinks.map((nb) => (
              <a
                key={`${nb.provider}-${nb.url}`}
                href={nb.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-md border border-emerald-600 text-emerald-800 dark:text-emerald-200 dark:border-emerald-500 text-sm font-medium hover:bg-emerald-50 dark:hover:bg-emerald-900/30"
              >
                <FaPlay className="text-xs" aria-hidden />
                <span>{nb.provider === 'binder' ? t('processOpenBinder') : t('processOpenColab')}</span>
                <FaExternalLinkAlt className="text-xs" aria-hidden />
              </a>
            ))}
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="inline-flex items-center min-h-10 px-3 rounded-md border border-gray-300 dark:border-gray-600 text-sm text-gray-700 dark:text-gray-200 hover:bg-white dark:hover:bg-gray-800"
            >
              {t('processClearSelection')}
            </button>
          </div>
        </div>
      )}

      {/* Scrollable SVG canvas */}
      {layout.nodes.length === 0 ? (
        <EmptyState>{t('processEmpty')}</EmptyState>
      ) : (
        <div className="relative left-1/2 w-[calc(100vw-2rem)] -translate-x-1/2 overflow-auto rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-2 max-h-[75vh]">
          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            width={layout.width}
            height={layout.height}
            className="block"
            role="img"
            aria-label={t('tabProcess')}
            data-testid="process-overview-svg"
          >
            <defs>
              <marker id="proc-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,0 L10,5 L0,10 z" className="fill-gray-400 dark:fill-gray-500" />
              </marker>
              <marker id="proc-arrow-hi" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,0 L10,5 L0,10 z" className="fill-blue-600 dark:fill-blue-400" />
              </marker>
            </defs>

            {/* Lane headers */}
            {layout.lanes.map((lane) => (
              <g key={lane.key}>
                <rect
                  x={lane.x}
                  y={6}
                  width={lane.w}
                  height={28}
                  rx={6}
                  fill={LANE_ACCENT[lane.key]}
                  fillOpacity={0.14}
                />
                <text
                  x={lane.x + 10}
                  y={24}
                  fontSize={12}
                  fontWeight={600}
                  className="fill-gray-800 dark:fill-gray-100"
                >
                  {t(LANE_HEADER_KEYS[lane.key])} ({lane.count})
                </text>
              </g>
            ))}

            {/* Background edges */}
            {layout.edges.map((e) => {
              const hi = isHighlightedEdge(e.from, e.to);
              if (hi) return null;
              return (
                <path
                  key={e.id}
                  d={e.path}
                  fill="none"
                  className={
                    effectiveSelected
                      ? 'stroke-gray-200 dark:stroke-gray-800'
                      : 'stroke-gray-300 dark:stroke-gray-600'
                  }
                  strokeWidth={1.25}
                  markerEnd="url(#proc-arrow)"
                />
              );
            })}

            {/* Highlighted edges on top */}
            {effectiveSelected &&
              layout.edges
                .filter((e) => isHighlightedEdge(e.from, e.to))
                .map((e) => (
                  <path
                    key={`${e.id}-hi`}
                    d={e.path}
                    fill="none"
                    className="stroke-blue-600 dark:stroke-blue-400"
                    strokeWidth={2.2}
                    markerEnd="url(#proc-arrow-hi)"
                  />
                ))}

            {/* Node cards */}
            {layout.nodes.map((p) => {
              const active = isHighlightedNode(p.node.id);
              const isSelected = p.node.id === effectiveSelected;
              const isQueryHit = p.matchedQuery;
              const accent = LANE_ACCENT[p.lane];
              const toggle = () => setSelectedId(isSelected ? null : p.node.id);
              return (
                <g
                  key={p.node.id}
                  role="button"
                  tabIndex={0}
                  onClick={toggle}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' || ev.key === ' ') {
                      ev.preventDefault();
                      toggle();
                    }
                  }}
                  aria-pressed={isSelected}
                  aria-label={p.node.label}
                  className="cursor-pointer focus:outline-none"
                  opacity={active ? 1 : 0.25}
                >
                  <title>{`${typeName(p.node, locale)}: ${p.node.label}`}</title>
                  <rect
                    x={p.x}
                    y={p.y}
                    width={p.w}
                    height={p.h}
                    rx={8}
                    className={
                      isSelected
                        ? 'fill-blue-50 dark:fill-blue-950 stroke-blue-600 dark:stroke-blue-400'
                        : isQueryHit
                          ? 'fill-amber-50 dark:fill-amber-950/60 stroke-amber-500'
                          : 'fill-white dark:fill-gray-800 stroke-gray-300 dark:stroke-gray-600'
                    }
                    strokeWidth={isSelected || isQueryHit ? 2.2 : 1.2}
                  />
                  {/* Left color stripe */}
                  <rect x={p.x} y={p.y} width={5} height={p.h} rx={2} fill={accent} />
                  <text
                    x={p.x + 12}
                    y={p.y + 17}
                    fontSize={10}
                    className="fill-gray-500 dark:fill-gray-400"
                  >
                    {shortLabel(typeName(p.node, locale), 26)}
                  </text>
                  <text
                    x={p.x + 12}
                    y={p.y + 36}
                    fontSize={12}
                    fontWeight={p.node.kind === 'activity' ? 600 : 500}
                    className="fill-gray-900 dark:fill-gray-100"
                  >
                    {shortLabel(p.node.label, 24)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}
