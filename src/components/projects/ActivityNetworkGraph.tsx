'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { FaProjectDiagram, FaTable } from 'react-icons/fa';
import { Link, useRouter } from '@/i18n/routing';
import type { NetworkEdge, NetworkNode } from '@/lib/store/queries';
import { SkeletonList, useJson } from '@/components/projects/browse/shared';
import { resourceHref } from '@/lib/store/links';
import { ENTITY_GROUP_TERMS, UI_TERMS, kindLabel } from '@/lib/ui/glossary';
import { entityGroup } from '@/lib/store/classify';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { compactIri, fieldLabel, typeLabel } from '@/components/resources/lib/labels';
import { radialLayout, wrapLabel } from '@/components/projects/network-layout';

type NetworkResponse = { nodes: NetworkNode[]; edges: NetworkEdge[]; truncated: boolean; center: string | null };

const KIND_COLORS: Record<string, string> = {
  activity: '#8b5cf6',
  entity: '#10b981',
  agent: '#f97316',
  place: '#0284c7',
};

/** Legend group of a node: places and institutions get their own colour. */
const colorKey = (n: Pick<NetworkNode, 'kind' | 'types'> | undefined) =>
  !n ? '' : n.kind === 'entity' && entityGroup(n.types) === 'place' ? 'place' : n.kind;

/** More linked records than this and the drawing's labels overlap: open on the table instead. */
const CROWDED_NODES = 12;

/**
 * 「つながり」: PROV network around a resource (activities ↔ entities ↔ agents), built from
 * GET /api/projects/{id}/activities/network. Clicking a node opens its page.
 */
export function ActivityNetworkGraph({ projectId, centerUri }: { projectId: string; centerUri: string }) {
  const t = useTranslations('DetailNetwork');
  const locale = useLocale();
  const lang = locale === 'en' ? 'en' : 'ja';
  const { advanced } = useAdvancedMode();
  const router = useRouter();
  const [depth, setDepth] = useState(1);
  /** The reader's explicit choice; null = decided by how crowded the drawing would be. */
  const [view, setView] = useState<'graph' | 'table' | null>(null);
  const { data, error } = useJson<NetworkResponse>(
    `/api/projects/${projectId}/activities/network?uri=${encodeURIComponent(centerUri)}&depth=${depth}`
  );

  const crowded = (data?.nodes.length ?? 0) > CROWDED_NODES;
  const showTable = view ? view === 'table' : crowded;
  const setShowTable = (table: boolean) => setView(table ? 'table' : 'graph');

  const byId = useMemo(() => new Map((data?.nodes ?? []).map((n) => [n.id, n])), [data]);

  const graph = useMemo(
    () => buildDrawing(data?.nodes ?? [], data?.edges ?? [], centerUri, crowded, (p, l) => fieldLabel(p, locale, null, l)),
    [data, centerUri, locale, crowded]
  );

  const openNode = (id: string) => {
    if (id === centerUri) return;
    const n = byId.get(id);
    const href = n && resourceHref(projectId, { id: n.resourceId, kind: n.kind, types: n.types });
    if (href) router.push(href);
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg dark:shadow-gray-900 p-6 md:p-8" data-testid="connections">
      <div className="mb-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">{UI_TERMS.connections[lang]}</h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            {!data
              ? t('loading')
              : advanced
                ? t('summaryAdvanced', { nodes: Math.max(0, data.nodes.length - 1), edges: data.edges.length })
                : data.edges.length > 0
                  ? t('summary', { nodes: Math.max(0, data.nodes.length - 1) })
                  : null}
            {data?.truncated && t('truncated')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <label className="text-sm text-gray-700 dark:text-gray-300">
            {t('range')}{' '}
            <select
              value={depth}
              onChange={(e) => setDepth(Number(e.target.value))}
              className="ml-1 min-h-11 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-2"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {t('steps', { n })}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setShowTable(false)}
            aria-pressed={!showTable}
            className={`min-h-11 px-3 rounded-lg font-semibold transition-colors text-sm ${
              !showTable ? 'bg-blue-600 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
            }`}
          >
            <FaProjectDiagram className="inline mr-1" aria-hidden />
            {t('graph')}
          </button>
          <button
            type="button"
            onClick={() => setShowTable(true)}
            aria-pressed={showTable}
            className={`min-h-11 px-3 rounded-lg font-semibold transition-colors text-sm ${
              showTable ? 'bg-blue-600 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
            }`}
          >
            <FaTable className="inline mr-1" aria-hidden />
            {t('table')}
          </button>
        </div>
      </div>

      {data && data.edges.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-4 text-xs text-gray-700 dark:text-gray-300">
          {Object.keys(KIND_COLORS)
            .filter((k) => k !== 'place' || data.nodes.some((n) => colorKey(n) === 'place'))
            .map((k) => (
              <div key={k} className="flex items-center gap-1">
                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: KIND_COLORS[k] }} />
                <span>{k === 'place' ? ENTITY_GROUP_TERMS.place[lang] : kindLabel(k, lang, true)}</span>
              </div>
            ))}
          {!showTable && <span className="text-gray-600 dark:text-gray-400">{t('legendHint')}</span>}
        </div>
      )}

      {data && crowded && data.edges.length > 0 && (
        <p role="status" className="mb-3 text-sm text-gray-700 dark:text-gray-300">
          {showTable ? t('crowdedTable', { nodes: data.nodes.length - 1 }) : t('crowdedGraph')}
        </p>
      )}

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!error && !data && <SkeletonList rows={1} className="h-[400px]" />}
      {!error && data && data.edges.length === 0 && (
        <p className="text-sm text-gray-600 dark:text-gray-400">{UI_TERMS.noConnections[lang]}</p>
      )}

      {!error && data && data.edges.length > 0 && !showTable && (
        <NetworkDrawing drawing={graph} centerUri={centerUri} crowded={crowded} onOpen={openNode} />
      )}

      {!error && data && data.edges.length > 0 && showTable && (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-gray-50 dark:bg-gray-900">
              <tr>
                {UI_TERMS.connectionHeaders[lang].map((h) => (
                  <th key={h} className="px-3 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {data.edges.map((e) => (
                <tr key={e.id} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                  {[e.source, null, e.target].map((id, i) => {
                    if (id === null) {
                      return (
                        <td key={i} className="px-3 py-3 text-sm text-gray-700 dark:text-gray-300">
                          {fieldLabel(e.predicate, locale, null, e.label)}
                          {/* Stored as prov:generated on the activity, prov:wasGeneratedBy on the record, or both. */}
                          {advanced && (
                            <code className="block text-xs text-gray-500 dark:text-gray-400 break-all" data-testid="edge-stated">
                              {(e.stated ?? [e.predicate]).map((p) => compactIri(p)).join(' / ')}
                            </code>
                          )}
                        </td>
                      );
                    }
                    const n = byId.get(id);
                    const href = n && id !== centerUri ? resourceHref(projectId, { id: n.resourceId, kind: n.kind, types: n.types }) : null;
                    return (
                      <td key={i} className="px-3 py-3 text-sm break-words">
                        <span
                          className="inline-block w-2 h-2 rounded-full mr-2"
                          style={{ backgroundColor: KIND_COLORS[colorKey(n)] ?? '#6b7280' }}
                        />
                        {href ? (
                          <Link href={href} className="text-blue-600 dark:text-blue-400 hover:underline">
                            {n?.label}
                          </Link>
                        ) : (
                          <span className={id === centerUri ? 'font-semibold text-gray-800 dark:text-gray-100' : ''}>{n?.label ?? id}</span>
                        )}
                        {n && <span className="ml-2 text-xs text-gray-600 dark:text-gray-400">{typeLabel(n.types[0], locale, n.typeLabel)}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

type Drawing = {
  width: number;
  height: number;
  nodes: { id: string; x: number; y: number; ring: number; r: number; fill: string; lines: string[]; full: string }[];
  edges: { key: string; a: string; b: string; path: string; lx: number; ly: number; label: string; arrowStart: boolean; arrowEnd: boolean }[];
};

const NODE_R = 9;
const CENTER_R = 13;
const LINE_H = 15;

/** Positions, wrapped labels and one line per pair of records (several relations share it, names joined). */
function buildDrawing(
  nodes: NetworkNode[],
  edges: NetworkEdge[],
  centerUri: string,
  crowded: boolean,
  edgeName: (predicate: string, label: string) => string
): Drawing {
  const pos = radialLayout(nodes, edges, centerUri);
  const lines = (n: NetworkNode) => wrapLabel(n.label, crowded ? 16 : 26, 2);
  const placed = nodes.map((n) => {
    const p = pos.get(n.id) ?? { x: 0, y: 0, ring: 0 };
    return { id: n.id, x: p.x, y: p.y, ring: p.ring, r: n.id === centerUri ? CENTER_R : NODE_R, fill: KIND_COLORS[colorKey(n)] ?? '#6b7280', lines: lines(n), full: n.label };
  });
  const at = new Map(placed.map((p) => [p.id, p]));

  const pairs = new Map<string, { a: string; b: string; names: string[]; ab: boolean; ba: boolean }>();
  for (const e of edges) {
    if (!at.has(e.source) || !at.has(e.target) || e.source === e.target) continue;
    const [a, b] = e.source < e.target ? [e.source, e.target] : [e.target, e.source];
    const k = `${a} ${b}`;
    const g = pairs.get(k) ?? { a, b, names: [], ab: false, ba: false };
    const name = edgeName(e.predicate, e.label);
    if (!g.names.includes(name)) g.names.push(name);
    if (e.source === a) g.ab = true;
    else g.ba = true;
    pairs.set(k, g);
  }
  const drawnEdges = [...pairs.entries()].map(([key, g]) => {
    const A = at.get(g.a)!;
    const B = at.get(g.b)!;
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const len = Math.hypot(dx, dy) || 1;
    // Stop the line at the circles so the arrowheads show.
    const sx = A.x + (dx / len) * (A.r + 2);
    const sy = A.y + (dy / len) * (A.r + 2);
    const ex = B.x - (dx / len) * (B.r + 4);
    const ey = B.y - (dy / len) * (B.r + 4);
    // Lines between records on the same ring would cut through the centre: bow them outwards.
    const mx = (sx + ex) / 2;
    const my = (sy + ey) / 2;
    const sameRing = A.ring > 0 && A.ring === B.ring;
    let path = `M${sx.toFixed(1)},${sy.toFixed(1)} L${ex.toFixed(1)},${ey.toFixed(1)}`;
    // Labels on the spokes sit nearer the centre, clear of the label under the outer record.
    const fromCenter = A.ring === 0 ? 0.42 : B.ring === 0 ? 0.58 : 0.5;
    let lx = sx + (ex - sx) * fromCenter;
    let ly = sy + (ey - sy) * fromCenter;
    if (sameRing) {
      const out = Math.hypot(mx, my) || 1;
      const bow = Math.min(70, len * 0.22);
      const cx = mx + (mx / out) * bow * 2;
      const cy = my + (my / out) * bow * 2;
      path = `M${sx.toFixed(1)},${sy.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
      lx = (sx + 2 * cx + ex) / 4;
      ly = (sy + 2 * cy + ey) / 4;
    }
    // Arrow heads point the canonical way (as in the table: record → how → other).
    return { key, a: g.a, b: g.b, path, lx, ly, label: g.names.join(' / '), arrowStart: g.ba, arrowEnd: g.ab };
  });

  // Room for the widest label and the label lines under the lowest circle.
  const halfW = (crowded ? 16 : 26) * 4 + 16;
  // Curves (their control points) count too, or a bowed line runs off the top of the box.
  const pts = drawnEdges.flatMap((e) => [...e.path.matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])]));
  const xs = [...placed.map((p) => p.x), ...pts.map((q) => q[0])];
  const ys = [...placed.map((p) => p.y), ...pts.map((q) => q[1] - CENTER_R)];
  const minX = Math.min(...xs) - halfW;
  const maxX = Math.max(...xs) + halfW;
  const minY = Math.min(...ys) - CENTER_R - 16;
  const maxY = Math.max(...ys) + CENTER_R + 8 + LINE_H * 2 + 8;
  for (const p of placed) {
    p.x -= minX;
    p.y -= minY;
  }
  const shift = (d: string) =>
    d.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, x, y) => `${(Number(x) - minX).toFixed(1)},${(Number(y) - minY).toFixed(1)}`);
  return {
    width: Math.ceil(maxX - minX),
    height: Math.ceil(maxY - minY),
    nodes: placed,
    edges: drawnEdges.map((e) => ({ ...e, path: shift(e.path), lx: e.lx - minX, ly: e.ly - minY })),
  };
}

/** The drawing as plain SVG: labels stay level and readable, every record is a link (Enter or click). */
function NetworkDrawing({ drawing, centerUri, crowded, onOpen }: { drawing: Drawing; centerUri: string; crowded: boolean; onOpen: (id: string) => void }) {
  const halo = 'stroke-white dark:stroke-gray-800';
  // Many records: the names of the lines would cover each other. Show them only for the record under the
  // pointer (or focused), and dim the other lines.
  const [hover, setHover] = useState<string | null>(null);
  // With nothing under the pointer, a crowded drawing highlights the lines of the record itself.
  const focus = hover ?? (crowded ? centerUri : null);
  const touches = (e: Drawing['edges'][number]) => focus !== null && (e.a === focus || e.b === focus);
  const showLabel = (e: Drawing['edges'][number]) => !crowded || touches(e);
  const lineClass = (e: Drawing['edges'][number]) =>
    touches(e) ? 'stroke-blue-500' : focus !== null ? 'stroke-gray-200 dark:stroke-gray-700' : 'stroke-gray-300 dark:stroke-gray-600';
  return (
    <div className="w-full overflow-auto rounded-lg border border-gray-300 dark:border-gray-700 p-2">
      <svg
        viewBox={`0 0 ${drawing.width} ${drawing.height}`}
        width={drawing.width}
        height={drawing.height}
        className="mx-auto block max-w-full h-auto"
        role="img"
        data-testid="network-drawing"
      >
        <defs>
          <marker id="net-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="fill-gray-400 dark:fill-gray-500" />
          </marker>
        </defs>
        {drawing.edges.map((e) => (
          <path
            key={e.key}
            d={e.path}
            fill="none"
            className={lineClass(e)}
            strokeWidth={touches(e) ? 2 : 1.5}
            markerEnd={e.arrowEnd ? 'url(#net-arrow)' : undefined}
            markerStart={e.arrowStart ? 'url(#net-arrow)' : undefined}
          />
        ))}
        {/* Highlighted lines last, so they lie on top. */}
        {drawing.edges.filter(touches).map((e) => (
          <path key={`${e.key}-h`} d={e.path} fill="none" className="stroke-blue-500" strokeWidth={2} />
        ))}
        {drawing.edges.filter(showLabel).map((e) => (
          <text
            key={`${e.key}-l`}
            x={e.lx}
            y={e.ly}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={11}
            className={`fill-gray-500 dark:fill-gray-400 ${halo}`}
            strokeWidth={4}
            paintOrder="stroke"
          >
            {e.label}
          </text>
        ))}
        {drawing.nodes.map((n) => {
          const isCenter = n.id === centerUri;
          const open = () => onOpen(n.id);
          return (
            <g
              key={n.id}
              {...(isCenter
                ? {}
                : {
                    role: 'link',
                    tabIndex: 0,
                    onClick: open,
                    onMouseEnter: () => setHover(n.id),
                    onMouseLeave: () => setHover(null),
                    onFocus: () => setHover(n.id),
                    onBlur: () => setHover(null),
                    onKeyDown: (ev: React.KeyboardEvent) => {
                      if (ev.key === 'Enter') open();
                    },
                    className: 'cursor-pointer focus:outline-none [&:focus_circle]:stroke-blue-500 [&:hover_text]:underline',
                  })}
              aria-label={n.full}
            >
              <title>{n.full}</title>
              <circle cx={n.x} cy={n.y} r={n.r} fill={n.fill} className="stroke-white dark:stroke-gray-800" strokeWidth={isCenter ? 3 : 2} />
              {n.lines.map((line, i) => (
                <text
                  key={i}
                  x={n.x}
                  y={n.y + n.r + 6 + LINE_H * i}
                  textAnchor="middle"
                  dominantBaseline="hanging"
                  fontSize={isCenter ? 13 : 12}
                  fontWeight={isCenter ? 600 : 400}
                  className={`fill-gray-800 dark:fill-gray-100 ${halo}`}
                  strokeWidth={4}
                  paintOrder="stroke"
                >
                  {line}
                </text>
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
