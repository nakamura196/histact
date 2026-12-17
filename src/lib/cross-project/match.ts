/**
 * Pure cross-project entity matching, provenance tracing, and comparison builder.
 *
 * Operates on plain resource rows fetched from Postgres (no triple store, no DB
 * imports here) so it can be thoroughly unit-tested in isolation and on the
 * JDH case studies.
 */
import type { ResourceKind } from '@prisma/client';
import { NS, localName, type Props } from '@/lib/rdf/terms';
import { entityGroup } from '@/lib/store/classify';
import { foldForSearch } from '@/lib/search/fold';

export type CrossProjectCategory =
  | 'software'
  | 'source'
  | 'cited'
  | 'place'
  | 'agent'
  | 'activity'
  | 'other';

export type MatchBasis = 'doi' | 'url' | 'label';

export type ProjectInfo = { id: string; title: string | null };

export type CrossProjectResourceRow = {
  id: string;
  projectId: string;
  uri: string;
  kind: ResourceKind;
  types: string[];
  label: string | null;
  props: Props;
};

export type LinkedRecordSummary = {
  id: string;
  uri: string;
  kind: ResourceKind;
  label: string;
  type: string;
};

export type SharedOccurrence = {
  projectId: string;
  projectTitle: string | null;
  resourceId: string;
  uri: string;
  kind: ResourceKind;
  types: string[];
  label: string;
  externalUrl: string | null;
  activities: LinkedRecordSummary[];
  activityTotal: number;
  findings: LinkedRecordSummary[];
  findingTotal: number;
};

export type SharedEntityGroup = {
  key: string;
  label: string;
  category: CrossProjectCategory;
  matchBasis: MatchBasis;
  canonicalUrl: string | null;
  projectCount: number;
  occurrenceCount: number;
  occurrences: SharedOccurrence[];
};

export type CrossProjectCompareOptions = {
  q?: string;
  category?: CrossProjectCategory;
  minProjects?: number;
  limit?: number;
};

export type CrossProjectCompareResult = {
  projects: ProjectInfo[];
  totalGroups: number;
  countsByCategory: Partial<Record<CrossProjectCategory, number>>;
  groups: SharedEntityGroup[];
};

const H = NS.hisrepo;
const P = NS.prov;
const S = NS.schema;
const CITO = 'http://purl.org/spar/cito/';

const SOFTWARE_TYPES = new Set([`${P}SoftwareAgent`, `${S}SoftwareSourceCode`, 'https://schema.org/SoftwareSourceCode']);
const CITED_TYPES = new Set([`${H}SecondarySource`, `${H}Source`, `${H}Publication`]);
const SOURCE_TYPES = new Set([`${H}PrimarySource`, `${H}Data`, `${S}Dataset`, `${S}ImageObject`, 'https://schema.org/Dataset', 'https://schema.org/ImageObject']);
const FINDING_TYPES = new Set([`${H}HistoricalKnowledge`, `${H}HistoricalDescription`]);

const URL_PREDS = [`${S}sameAs`, `${S}url`, `${S}codeRepository`, 'https://schema.org/sameAs', 'https://schema.org/url', 'https://schema.org/codeRepository'];
const LABEL_PREDS = [`${NS.rdfs}label`, `${S}name`, `${NS.dcterms}title`, `${NS.dc}title`, `${NS.skos}prefLabel`];

const DOI_URL_RE = /^https?:\/\/(?:dx\.)?doi\.org\/(10\.\d{4,9}\/\S+)$/i;
const DOI_PREFIX_RE = /^doi:\s*(10\.\d{4,9}\/\S+)$/i;
const GENERIC_NOTEBOOK_RE = /^(?:article|notebook|main|index|analysis)\.ipynb\b/i;

export function displayLabelOf(r: Pick<CrossProjectResourceRow, 'label' | 'uri' | 'props'>): string {
  if (r.label?.trim()) return r.label.trim();
  for (const p of LABEL_PREDS) {
    const v = r.props[p]?.find((t) => t.type === 'literal' && t.value.trim())?.value;
    if (v) return v.trim();
  }
  return localName(r.uri);
}

export function categorizeResource(r: Pick<CrossProjectResourceRow, 'kind' | 'types'>): CrossProjectCategory {
  if (r.kind === 'activity') return 'activity';
  if (r.types.some((t) => SOFTWARE_TYPES.has(t))) return 'software';
  if (r.kind === 'agent') return 'agent';
  if (entityGroup(r.types) === 'place') return 'place';
  if (r.types.some((t) => SOURCE_TYPES.has(t))) return 'source';
  if (r.types.some((t) => CITED_TYPES.has(t))) return 'cited';
  return 'other';
}

/** Normalize a DOI string or doi.org URL to `doi:10.xxxx/...` (lowercase). */
export function normalizeDoi(raw: string): string | null {
  const s = raw.trim();
  const m1 = DOI_URL_RE.exec(s);
  if (m1) return `doi:${m1[1].replace(/\/+$/, '').toLowerCase()}`;
  const m2 = DOI_PREFIX_RE.exec(s);
  if (m2) return `doi:${m2[1].replace(/\/+$/, '').toLowerCase()}`;
  return null;
}

/**
 * Normalize an external HTTP(S) URL for cross-project matching:
 * - ignores internal GakuNin RDM node IRIs
 * - lowercases host, strips leading `www.`
 * - drops protocol difference (http vs https), trailing slash, fragment, and utm_* params
 */
export function normalizeExternalUrl(raw: string): { key: string; display: string } | null {
  const s = raw.trim();
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'api.rdm.nii.ac.jp') return null;
    const path = u.pathname.replace(/\/+$/, '');
    const kept = new URLSearchParams();
    for (const [k, v] of u.searchParams.entries()) {
      if (!k.toLowerCase().startsWith('utm_')) kept.append(k, v);
    }
    kept.sort();
    const qs = kept.toString();
    const canonical = `${host}${path}${qs ? `?${qs}` : ''}`;
    return { key: `url:${canonical}`, display: `https://${u.hostname}${u.pathname}${qs ? `?${qs}` : ''}` };
  } catch {
    return null;
  }
}

type ExtractedIds = {
  dois: string[];
  urls: Array<{ key: string; display: string }>;
  primaryDisplayUrl: string | null;
  hasCodeRepo: boolean;
};

function extractExternalIds(props: Props): ExtractedIds {
  const dois: string[] = [];
  const urls: Array<{ key: string; display: string }> = [];
  const seenDoi = new Set<string>();
  const seenUrl = new Set<string>();
  let primaryDisplayUrl: string | null = null;
  let hasCodeRepo = false;

  for (const pred of URL_PREDS) {
    const terms = props[pred] ?? [];
    if ((pred === `${S}codeRepository` || pred === 'https://schema.org/codeRepository') && terms.length > 0) {
      hasCodeRepo = true;
    }
    for (const t of terms) {
      const val = t.value?.trim();
      if (!val) continue;
      const doi = normalizeDoi(val);
      if (doi) {
        if (!seenDoi.has(doi)) {
          seenDoi.add(doi);
          dois.push(doi);
        }
        if (!primaryDisplayUrl) primaryDisplayUrl = `https://doi.org/${doi.slice(4)}`;
        continue;
      }
      const u = normalizeExternalUrl(val);
      if (u) {
        if (!seenUrl.has(u.key)) {
          seenUrl.add(u.key);
          urls.push(u);
        }
        if (!primaryDisplayUrl) primaryDisplayUrl = u.display;
      }
    }
  }
  return { dois, urls, primaryDisplayUrl, hasCodeRepo };
}

type ProjectGraph = {
  byUri: Map<string, CrossProjectResourceRow>;
  /** uri -> activities directly connected to it */
  activitiesOf: Map<string, Set<string>>;
  /** uri -> downstream uris (generated outputs, derived entities, citing findings) */
  downstreamOf: Map<string, Set<string>>;
};

function buildProjectGraph(rows: CrossProjectResourceRow[]): ProjectGraph {
  const byUri = new Map(rows.map((r) => [r.uri, r]));
  const activitiesOf = new Map<string, Set<string>>();
  const downstreamOf = new Map<string, Set<string>>();

  const addAct = (entityUri: string, actUri: string) => {
    let set = activitiesOf.get(entityUri);
    if (!set) activitiesOf.set(entityUri, (set = new Set()));
    set.add(actUri);
  };
  const addDown = (fromUri: string, toUri: string) => {
    if (fromUri === toUri) return;
    let set = downstreamOf.get(fromUri);
    if (!set) downstreamOf.set(fromUri, (set = new Set()));
    set.add(toUri);
  };

  for (const r of rows) {
    const uriTargets = (pred: string) => (r.props[pred] ?? []).filter((t) => t.type === 'uri' && byUri.has(t.value)).map((t) => t.value);

    if (r.kind === 'activity') {
      // Activity uses / associates / cites / is located at X => X -> Activity
      for (const pred of [`${P}used`, `${P}wasAssociatedWith`, `${H}citing`, `${P}atLocation`]) {
        for (const target of uriTargets(pred)) {
          addAct(target, r.uri);
          addDown(target, r.uri);
        }
      }
      // Activity generates Y => Activity -> Y
      for (const target of uriTargets(`${P}generated`)) {
        addAct(target, r.uri);
        addDown(r.uri, target);
      }
    } else {
      // Entity wasGeneratedBy Activity => Activity -> Entity
      for (const act of uriTargets(`${P}wasGeneratedBy`)) {
        if (byUri.get(act)?.kind === 'activity') {
          addAct(r.uri, act);
          addDown(act, r.uri);
        }
      }
      // Entity wasDerivedFrom X => X -> Entity
      for (const src of uriTargets(`${P}wasDerivedFrom`)) {
        addDown(src, r.uri);
      }
      // CiTO: Finding supports/qualifies/disputes CitedWork => CitedWork -> Finding
      for (const pred of [`${CITO}supports`, `${CITO}qualifies`, `${CITO}disputes`]) {
        for (const cited of uriTargets(pred)) {
          addDown(cited, r.uri);
        }
      }
      // Colligation: source -> target
      const sources = uriTargets(`${H}source`);
      const targets = uriTargets(`${H}target`);
      for (const s of sources) {
        for (const t of targets) addDown(s, t);
      }
    }
  }

  return { byUri, activitiesOf, downstreamOf };
}

function traceProvenance(
  graph: ProjectGraph,
  startUri: string,
  maxItems = 10
): {
  activities: LinkedRecordSummary[];
  activityTotal: number;
  findings: LinkedRecordSummary[];
  findingTotal: number;
} {
  const toSummary = (r: CrossProjectResourceRow): LinkedRecordSummary => ({
    id: r.id,
    uri: r.uri,
    kind: r.kind,
    label: displayLabelOf(r),
    type: r.types[0] ?? '',
  });

  const actUris = [...(graph.activitiesOf.get(startUri) ?? [])];
  const activities = actUris
    .map((u) => graph.byUri.get(u))
    .filter((r): r is CrossProjectResourceRow => Boolean(r))
    .map(toSummary);

  // BFS up to 4 hops downstream to collect HistoricalKnowledge / HistoricalDescription
  const foundUris = new Set<string>();
  const visited = new Set<string>([startUri]);
  let frontier = [startUri];
  for (let depth = 0; depth < 4 && frontier.length > 0; depth++) {
    const next: string[] = [];
    for (const u of frontier) {
      for (const v of graph.downstreamOf.get(u) ?? []) {
        if (visited.has(v)) continue;
        visited.add(v);
        const target = graph.byUri.get(v);
        if (!target) continue;
        if (target.types.some((t) => FINDING_TYPES.has(t))) {
          foundUris.add(v);
        }
        next.push(v);
      }
    }
    frontier = next;
  }

  const findings = [...foundUris]
    .map((u) => graph.byUri.get(u))
    .filter((r): r is CrossProjectResourceRow => Boolean(r))
    .map(toSummary);

  return {
    activities: activities.slice(0, maxItems),
    activityTotal: activities.length,
    findings: findings.slice(0, maxItems),
    findingTotal: findings.length,
  };
}

/**
 * Group matching resources across multiple projects and attach per-project
 * activities and downstream findings.
 */
export function compareAcrossProjects(
  projects: ProjectInfo[],
  rows: CrossProjectResourceRow[],
  opts: CrossProjectCompareOptions = {}
): CrossProjectCompareResult {
  const minProjects = Math.max(1, opts.minProjects ?? 2);
  const limit = Math.max(1, opts.limit ?? 100);
  const qFolded = opts.q ? foldForSearch(opts.q).trim() : '';

  const titleByProject = new Map(projects.map((p) => [p.id, p.title]));
  const rowsByProject = new Map<string, CrossProjectResourceRow[]>();
  for (const r of rows) {
    let list = rowsByProject.get(r.projectId);
    if (!list) rowsByProject.set(r.projectId, (list = []));
    list.push(r);
  }
  const graphByProject = new Map<string, ProjectGraph>();
  for (const [pid, list] of rowsByProject) {
    graphByProject.set(pid, buildProjectGraph(list));
  }

  type Bucket = {
    key: string;
    matchBasis: MatchBasis;
    category: CrossProjectCategory;
    canonicalUrl: string | null;
    items: Array<{ row: CrossProjectResourceRow; label: string; externalUrl: string | null }>;
  };

  const buckets = new Map<string, Bucket>();
  const labelIndex = new Map<string, string>(); // `${category}|${foldedLabel}` -> bucketKey (for URL-backed buckets)

  type Prepared = {
    row: CrossProjectResourceRow;
    label: string;
    folded: string;
    category: CrossProjectCategory;
    ids: ExtractedIds;
  };

  const prepared: Prepared[] = rows.map((row) => {
    const label = displayLabelOf(row);
    return {
      row,
      label,
      folded: foldForSearch(label).trim(),
      category: categorizeResource(row),
      ids: extractExternalIds(row.props ?? {}),
    };
  });

  // Pass 1: DOI and canonical external URL clusters (highest precision)
  const unclustered: Prepared[] = [];
  for (const item of prepared) {
    let key: string | null = null;
    let basis: MatchBasis | null = null;
    let canonicalUrl: string | null = null;

    if (item.ids.dois.length > 0) {
      key = item.ids.dois[0];
      basis = 'doi';
      canonicalUrl = `https://doi.org/${key.slice(4)}`;
    } else if (item.ids.urls.length > 0) {
      key = item.ids.urls[0].key;
      basis = 'url';
      canonicalUrl = item.ids.urls[0].display;
    }

    if (key && basis) {
      let b = buckets.get(key);
      if (!b) {
        b = { key, matchBasis: basis, category: item.category, canonicalUrl, items: [] };
        buckets.set(key, b);
      }
      b.items.push({ row: item.row, label: item.label, externalUrl: item.ids.primaryDisplayUrl });
      if (item.folded.length >= 2 && !item.ids.hasCodeRepo) {
        const lk = `${item.category}|${item.folded}`;
        if (!labelIndex.has(lk)) labelIndex.set(lk, key);
      }
    } else {
      unclustered.push(item);
    }
  }

  // Pass 2: Records without external URL/DOI — attach to an existing URL bucket of the
  // same category & normalized label if present, otherwise cluster by category + normalized label.
  for (const item of unclustered) {
    if (item.folded.length < 2) continue;
    if (item.category === 'software' && GENERIC_NOTEBOOK_RE.test(item.label)) continue;

    const lk = `${item.category}|${item.folded}`;
    const existingKey = labelIndex.get(lk);
    if (existingKey && buckets.has(existingKey)) {
      buckets.get(existingKey)!.items.push({ row: item.row, label: item.label, externalUrl: null });
      continue;
    }

    const key = `label:${lk}`;
    let b = buckets.get(key);
    if (!b) {
      b = { key, matchBasis: 'label', category: item.category, canonicalUrl: null, items: [] };
      buckets.set(key, b);
    }
    b.items.push({ row: item.row, label: item.label, externalUrl: null });
  }

  // Filter buckets by minProjects, query, and compute category counts before category filter
  const allMatching: SharedEntityGroup[] = [];
  for (const b of buckets.values()) {
    const distinctProjects = new Set(b.items.map((x) => x.row.projectId));
    if (distinctProjects.size < minProjects) continue;

    // Pick the cleanest representative label (shortest non-empty label among occurrences)
    const repLabel = [...b.items]
      .map((x) => x.label)
      .sort((a, bLabel) => a.length - bLabel.length || a.localeCompare(bLabel))[0];

    if (qFolded) {
      const haystacks = [
        repLabel,
        b.canonicalUrl ?? '',
        ...b.items.map((x) => x.label),
        ...b.items.map((x) => x.externalUrl ?? ''),
      ];
      if (!haystacks.some((h) => foldForSearch(h).includes(qFolded))) continue;
    }

    const occurrences: SharedOccurrence[] = b.items
      .map((x) => {
        const graph = graphByProject.get(x.row.projectId)!;
        const prov = traceProvenance(graph, x.row.uri);
        return {
          projectId: x.row.projectId,
          projectTitle: titleByProject.get(x.row.projectId) ?? null,
          resourceId: x.row.id,
          uri: x.row.uri,
          kind: x.row.kind,
          types: x.row.types,
          label: x.label,
          externalUrl: x.externalUrl,
          activities: prov.activities,
          activityTotal: prov.activityTotal,
          findings: prov.findings,
          findingTotal: prov.findingTotal,
        };
      })
      .sort((a, bOcc) => a.projectId.localeCompare(bOcc.projectId) || a.label.localeCompare(bOcc.label));

    allMatching.push({
      key: b.key,
      label: repLabel,
      category: b.category,
      matchBasis: b.matchBasis,
      canonicalUrl: b.canonicalUrl,
      projectCount: distinctProjects.size,
      occurrenceCount: occurrences.length,
      occurrences,
    });
  }

  // Facet counts by category (ignoring opts.category so the UI can show counts per tab/chip)
  const countsByCategory: Partial<Record<CrossProjectCategory, number>> = {};
  for (const g of allMatching) {
    countsByCategory[g.category] = (countsByCategory[g.category] ?? 0) + 1;
  }

  const filtered = opts.category ? allMatching.filter((g) => g.category === opts.category) : allMatching;
  // Sort: more projects first, then URL/DOI matches over label-only, then alphabetically
  const basisRank: Record<MatchBasis, number> = { doi: 0, url: 1, label: 2 };
  filtered.sort(
    (a, b) =>
      b.projectCount - a.projectCount ||
      basisRank[a.matchBasis] - basisRank[b.matchBasis] ||
      b.occurrenceCount - a.occurrenceCount ||
      a.label.localeCompare(b.label, 'ja')
  );

  return {
    projects,
    totalGroups: filtered.length,
    countsByCategory,
    groups: filtered.slice(0, limit),
  };
}
