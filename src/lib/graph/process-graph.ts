/**
 * Pure layout & provenance-flow builder for the whole-project Process Overview Graph.
 *
 * Groups project records into left-to-right research lanes (Sources/Cited ->
 * Problematizing -> Collecting/Editing -> Analysis/Scripts -> Interpreting ->
 * Colligating/Narrating), normalizes PROV/HisRePO edges into process-flow
 * direction (input -> activity -> output -> finding -> narrative), and computes
 * deterministic SVG coordinates + transitive upstream/downstream provenance.
 */
import type { NetworkEdge, NetworkNode } from '@/lib/store/queries';
import { NS } from '@/lib/rdf/terms';
import { CLASS_BY_IRI } from '@/lib/ontology';
import { entityGroup } from '@/lib/store/classify';
import { foldForSearch } from '@/lib/search/fold';

export type ProcessLaneKey =
  | 'sources'
  | 'problematizing'
  | 'collecting'
  | 'extracting'
  | 'interpreting'
  | 'narrating'
  | 'agents';

export const LANE_ORDER: readonly ProcessLaneKey[] = [
  'sources',
  'problematizing',
  'collecting',
  'extracting',
  'interpreting',
  'narrating',
  'agents',
] as const;

export type ProcessGraphOptions = {
  showCited?: boolean;
  showAgents?: boolean;
  query?: string;
};

export type PlacedProcessNode = {
  node: NetworkNode;
  lane: ProcessLaneKey;
  isCited: boolean;
  isSoftware: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  matchedQuery: boolean;
};

export type PlacedProcessEdge = {
  id: string;
  /** Process-flow source (upstream) node URI. */
  from: string;
  /** Process-flow target (downstream) node URI. */
  to: string;
  predicate: string;
  label: string;
  path: string;
};

export type ProcessLaneColumn = {
  key: ProcessLaneKey;
  x: number;
  w: number;
  count: number;
};

export type ProcessGraphLayout = {
  width: number;
  height: number;
  lanes: ProcessLaneColumn[];
  nodes: PlacedProcessNode[];
  edges: PlacedProcessEdge[];
  hiddenCitedCount: number;
  hiddenAgentCount: number;
};

const H = NS.hisrepo;
const P = NS.prov;
const S = NS.schema;
const CITO = 'http://purl.org/spar/cito/';

const CARD_W = 204;
const CARD_H = 54;
const COL_GAP = 56;
const ROW_GAP = 14;
const PAD_X = 20;
const HEADER_H = 44;
const PAD_BOTTOM = 24;

/** Walk ontology parents to find a known HisRePO stage class. */
function ancestorStage(types: string[]): string | null {
  const known = new Set([
    `${H}Problematizing`,
    `${H}Collecting`,
    `${H}SourceEditing`,
    `${H}Extracting`,
    `${H}Interpreting`,
    `${H}Colligating`,
    `${H}Narrating`,
  ]);
  for (const t of types) {
    const seen = new Set<string>();
    let cur: string | undefined = t;
    while (cur && !seen.has(cur)) {
      if (known.has(cur)) return cur;
      seen.add(cur);
      cur = CLASS_BY_IRI.get(cur)?.parents[0];
    }
  }
  return null;
}

/**
 * Normalize a PROV / HisRePO / CiTO edge into process-flow direction (`from` -> `to`),
 * where `from` is upstream (input / earlier stage) and `to` is downstream (output / later stage).
 */
export function flowDirectionOfEdge(e: Pick<NetworkEdge, 'source' | 'target' | 'predicate'>): { from: string; to: string } {
  const p = e.predicate;
  // In PROV-O, these point from downstream -> upstream, so we flip them for left-to-right flow:
  if (
    p === `${P}used` ||
    p === `${P}wasGeneratedBy` ||
    p === `${P}wasDerivedFrom` ||
    p === `${P}wasAssociatedWith` ||
    p === `${P}wasAttributedTo` ||
    p === `${P}wasInformedBy` ||
    p === `${P}wasInfluencedBy` ||
    p === `${P}hadPrimarySource` ||
    p === `${P}wasQuotedFrom` ||
    p === `${P}atLocation` ||
    p === `${H}citing` ||
    p === `${H}satisfies` ||
    p === `${H}source` ||
    p === `${CITO}supports` ||
    p === `${CITO}qualifies` ||
    p === `${CITO}disputes`
  ) {
    return { from: e.target, to: e.source };
  }
  return { from: e.source, to: e.target };
}

export function classifyProcessLane(node: NetworkNode, generatedUris: ReadonlySet<string>): {
  lane: ProcessLaneKey;
  isCited: boolean;
  isSoftware: boolean;
} {
  const has = (iri: string) => node.types.includes(iri);
  const isSoftware =
    has(`${P}SoftwareAgent`) ||
    has(`${S}SoftwareSourceCode`) ||
    has('https://schema.org/SoftwareSourceCode');

  if (node.kind === 'activity') {
    const st = ancestorStage(node.types);
    if (st === `${H}Problematizing`) return { lane: 'problematizing', isCited: false, isSoftware: false };
    if (st === `${H}Collecting` || st === `${H}SourceEditing`) return { lane: 'collecting', isCited: false, isSoftware: false };
    if (st === `${H}Extracting`) return { lane: 'extracting', isCited: false, isSoftware: false };
    if (st === `${H}Interpreting`) return { lane: 'interpreting', isCited: false, isSoftware: false };
    if (st === `${H}Colligating` || st === `${H}Narrating`) return { lane: 'narrating', isCited: false, isSoftware: false };
    return { lane: 'collecting', isCited: false, isSoftware: false };
  }

  if (isSoftware) {
    return { lane: 'extracting', isCited: false, isSoftware: true };
  }

  if (node.kind === 'agent') {
    return { lane: 'agents', isCited: false, isSoftware: false };
  }

  if (has(`${H}Question`)) return { lane: 'problematizing', isCited: false, isSoftware: false };
  if (has(`${S}ImageObject`) || has('https://schema.org/ImageObject')) return { lane: 'extracting', isCited: false, isSoftware: false };
  if (has(`${H}HistoricalKnowledge`)) return { lane: 'interpreting', isCited: false, isSoftware: false };
  if (has(`${H}HistoricalDescription`) || has(`${H}Colligation`) || has(`${H}Publication`)) {
    return { lane: 'narrating', isCited: false, isSoftware: false };
  }

  const isCited =
    !generatedUris.has(node.id) &&
    (has(`${H}SecondarySource`) || has(`${H}Source`));
  if (isCited) return { lane: 'sources', isCited: true, isSoftware: false };

  if (has(`${H}PrimarySource`) || entityGroup(node.types) === 'place') {
    return { lane: 'sources', isCited: false, isSoftware: false };
  }
  if (has(`${S}Dataset`) || has('https://schema.org/Dataset') || has(`${H}Data`)) {
    return { lane: generatedUris.has(node.id) ? 'collecting' : 'sources', isCited: false, isSoftware: false };
  }

  return { lane: generatedUris.has(node.id) ? 'collecting' : 'sources', isCited: false, isSoftware: false };
}

/**
 * Compute transitive upstream (ancestors) and downstream (descendants) node URIs
 * along process-flow edges, safely guarding against cycles.
 */
export function traceFlowNeighborhood(
  edges: ReadonlyArray<Pick<PlacedProcessEdge, 'from' | 'to'>>,
  focusId: string
): { upstream: Set<string>; downstream: Set<string> } {
  const fwd = new Map<string, string[]>();
  const rev = new Map<string, string[]>();
  for (const e of edges) {
    if (e.from === e.to) continue;
    let f = fwd.get(e.from);
    if (!f) fwd.set(e.from, (f = []));
    f.push(e.to);
    let r = rev.get(e.to);
    if (!r) rev.set(e.to, (r = []));
    r.push(e.from);
  }

  const walk = (adj: Map<string, string[]>): Set<string> => {
    const out = new Set<string>();
    const queue = [focusId];
    const seen = new Set<string>([focusId]);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nxt of adj.get(cur) ?? []) {
        if (seen.has(nxt)) continue;
        seen.add(nxt);
        out.add(nxt);
        queue.push(nxt);
      }
    }
    return out;
  };

  return { upstream: walk(rev), downstream: walk(fwd) };
}

/**
 * Build a complete deterministic SVG layout for the project's research process.
 */
export function buildProcessGraph(
  nodes: NetworkNode[],
  edges: NetworkEdge[],
  opts: ProcessGraphOptions = {}
): ProcessGraphLayout {
  const showCited = opts.showCited ?? true;
  const showAgents = opts.showAgents ?? true;
  const qFolded = opts.query ? foldForSearch(opts.query).trim() : '';

  // Identify entities generated by an activity (canonical predicate is prov:wasGeneratedBy with source=entity)
  const generatedUris = new Set<string>();
  for (const e of edges) {
    if (e.predicate === `${P}wasGeneratedBy`) generatedUris.add(e.source);
    if (e.predicate === `${P}generated`) generatedUris.add(e.target);
  }

  let hiddenCitedCount = 0;
  let hiddenAgentCount = 0;

  const grouped = new Map<ProcessLaneKey, Array<{ node: NetworkNode; isCited: boolean; isSoftware: boolean; matchedQuery: boolean }>>();
  for (const lane of LANE_ORDER) grouped.set(lane, []);

  for (const node of nodes) {
    const { lane, isCited, isSoftware } = classifyProcessLane(node, generatedUris);
    if (isCited && !showCited) {
      hiddenCitedCount++;
      continue;
    }
    if (lane === 'agents' && !showAgents) {
      hiddenAgentCount++;
      continue;
    }
    const matchedQuery = qFolded ? foldForSearch(node.label).includes(qFolded) : false;
    grouped.get(lane)!.push({ node, isCited, isSoftware, matchedQuery });
  }

  const activeLanes = LANE_ORDER.filter((lane) => (grouped.get(lane)?.length ?? 0) > 0);
  if (activeLanes.length === 0) {
    return { width: 0, height: 0, lanes: [], nodes: [], edges: [], hiddenCitedCount, hiddenAgentCount };
  }

  const placedNodes: PlacedProcessNode[] = [];
  const nodeMap = new Map<string, PlacedProcessNode>();
  const lanes: ProcessLaneColumn[] = [];
  let maxY = HEADER_H + PAD_BOTTOM;

  activeLanes.forEach((laneKey, colIdx) => {
    const x = PAD_X + colIdx * (CARD_W + COL_GAP);
    const items = grouped.get(laneKey)!;
    // Activities first, then entities/software, then alphabetically
    items.sort((a, b) => {
      const aAct = a.node.kind === 'activity' ? 0 : 1;
      const bAct = b.node.kind === 'activity' ? 0 : 1;
      if (aAct !== bAct) return aAct - bAct;
      return a.node.label.localeCompare(b.node.label, 'ja');
    });

    lanes.push({ key: laneKey, x, w: CARD_W, count: items.length });

    items.forEach((item, rowIdx) => {
      const y = HEADER_H + rowIdx * (CARD_H + ROW_GAP);
      const placed: PlacedProcessNode = {
        node: item.node,
        lane: laneKey,
        isCited: item.isCited,
        isSoftware: item.isSoftware,
        x,
        y,
        w: CARD_W,
        h: CARD_H,
        matchedQuery: item.matchedQuery,
      };
      placedNodes.push(placed);
      nodeMap.set(item.node.id, placed);
      maxY = Math.max(maxY, y + CARD_H + PAD_BOTTOM);
    });
  });

  // Build deduplicated process-flow edges between visible nodes
  const edgeMap = new Map<string, PlacedProcessEdge>();
  for (const e of edges) {
    const { from, to } = flowDirectionOfEdge(e);
    const A = nodeMap.get(from);
    const B = nodeMap.get(to);
    if (!A || !B || from === to) continue;

    const key = `${from}|${to}`;
    if (edgeMap.has(key)) continue;

    let path: string;
    if (A.x === B.x) {
      // Same lane: arc cleanly to the right of the column
      const sx = A.x + A.w;
      const sy = A.y + A.h / 2;
      const ex = B.x + B.w;
      const ey = B.y + B.h / 2;
      const bulge = Math.min(36, 16 + Math.abs(ey - sy) * 0.08);
      path = `M${sx.toFixed(1)},${sy.toFixed(1)} C${(sx + bulge).toFixed(1)},${sy.toFixed(1)} ${(ex + bulge).toFixed(1)},${ey.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
    } else if (A.x < B.x) {
      // Left-to-right flow
      const sx = A.x + A.w;
      const sy = A.y + A.h / 2;
      const ex = B.x;
      const ey = B.y + B.h / 2;
      const dx = (ex - sx) * 0.45;
      path = `M${sx.toFixed(1)},${sy.toFixed(1)} C${(sx + dx).toFixed(1)},${sy.toFixed(1)} ${(ex - dx).toFixed(1)},${ey.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
    } else {
      // Right-to-left feedback edge
      const sx = A.x;
      const sy = A.y + A.h / 2;
      const ex = B.x + B.w;
      const ey = B.y + B.h / 2;
      const dx = (sx - ex) * 0.45;
      path = `M${sx.toFixed(1)},${sy.toFixed(1)} C${(sx - dx).toFixed(1)},${sy.toFixed(1)} ${(ex + dx).toFixed(1)},${ey.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
    }

    edgeMap.set(key, {
      id: e.id,
      from,
      to,
      predicate: e.predicate,
      label: e.label,
      path,
    });
  }

  const width = PAD_X * 2 + activeLanes.length * CARD_W + Math.max(0, activeLanes.length - 1) * COL_GAP + 24;
  return {
    width,
    height: maxY,
    lanes,
    nodes: placedNodes,
    edges: [...edgeMap.values()],
    hiddenCitedCount,
    hiddenAgentCount,
  };
}
