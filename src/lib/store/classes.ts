/**
 * Class tree and predicate vocabulary of a project, derived from the
 * resources table (rdfs:Class / owl:Class / rdf:Property rows, rdfs:subClassOf,
 * and the rdf:type values actually used) plus built-in HisRePO / PROV defaults.
 */
import { prisma } from '@/lib/db';
import { NS, localName, uriValues, type Props, type RdfTerm } from '@/lib/rdf/terms';
import { countByTypes } from '@/lib/store/resources';
import { subclassClosure } from '@/lib/store/classify';
import { listProfiles } from '@/lib/store/profiles';
import { FIELD_TEMPLATES, kindShape } from '@/lib/profiles/standard/fields';
import { PREDICATE_TERMS } from '@/lib/ui/glossary';
import { KIND_ROOT_CLASS, listedPredicates, offeredClasses } from '@/lib/ontology';

export type ClassKind = 'activity' | 'entity' | 'agent';
export const CLASS_KINDS: ClassKind[] = ['activity', 'entity', 'agent'];

export const KIND_ROOT: Record<ClassKind, string> = KIND_ROOT_CLASS;

type BuiltIn = { uri: string; parent: string | null; label: string; comment?: string };

/**
 * Defaults present in every project: classes with histact:offerAsKind in
 * ontology/histact-overlay.ttl (parents from HisRePO.ttl, see src/lib/ontology).
 */
const BUILT_IN: Record<ClassKind, BuiltIn[]> = Object.fromEntries(
  CLASS_KINDS.map((kind) => [
    kind,
    offeredClasses(kind).map((c) => ({ uri: c.uri, parent: c.parent, label: localName(c.uri), ...(c.comment ? { comment: c.comment } : {}) })),
  ])
) as Record<ClassKind, BuiltIn[]>;

const META_CLASSES = new Set([
  `${NS.rdfs}Class`, `${NS.rdf}Property`, `${NS.owl}Class`, `${NS.owl}ObjectProperty`, `${NS.owl}DatatypeProperty`,
  `${NS.owl}Ontology`, `${NS.sh}NodeShape`, `${NS.sh}PropertyShape`, `${NS.skos}ConceptScheme`,
  'https://next-dydra.vercel.app/vocabulary/schema#Vocabulary',
]);

/** Prefer a Japanese literal, then an untagged one, then anything. */
export function pickLiteral(terms: RdfTerm[] | undefined): string | null {
  if (!terms?.length) return null;
  const lits = terms.filter((t) => t.type === 'literal');
  const ja = lits.find((t) => t.type === 'literal' && t['xml:lang']?.startsWith('ja'));
  const plain = lits.find((t) => t.type === 'literal' && !t['xml:lang']);
  return (ja ?? plain ?? lits[0])?.value.trim() ?? null;
}

export type ClassNode = {
  uri: string;
  label: string;
  comment: string | null;
  /** Parents inside this kind's tree (empty only for the root). */
  parents: string[];
  children: string[];
  /** All rdfs:subClassOf values as declared, including ones outside the tree. */
  superClasses: string[];
  depth: number;
  builtIn: boolean;
  declared: boolean;
  instanceCount: number;
  /** Instances of this class and all its descendants (an instance typed with several of them counts once per class). */
  totalInstanceCount: number;
  /** Profile that forms use for this class, if any. */
  profile: { id: string; label: string | null; count: number } | null;
};

export async function getClassTree(projectId: string, kind: ClassKind): Promise<{ roots: string[]; classes: ClassNode[] }> {
  const [schemaRows, usedTypes, profiles] = await Promise.all([
    prisma.resource.findMany({ where: { projectId, kind: 'schema', deletedAt: null }, select: { uri: true, types: true, props: true } }),
    prisma.$queryRaw<Array<{ t: string; kind: string }>>`
      SELECT DISTINCT t, kind::text AS kind FROM resources, unnest(types) AS t
      WHERE project_id = ${projectId} AND deleted_at IS NULL AND kind::text IN ('activity', 'entity', 'agent')`,
    listProfiles(projectId),
  ]);

  const schema = schemaRows.map((r) => ({ ...r, props: r.props as Props }));
  const closure = subclassClosure(schema);
  const declaredClasses = new Map(
    schema.filter((r) => r.types.some((t) => t === `${NS.rdfs}Class` || t === `${NS.owl}Class`)).map((r) => [r.uri, r])
  );
  const superOf = new Map<string, string[]>();
  for (const r of schema) {
    const sup = uriValues(r.props, `${NS.rdfs}subClassOf`);
    if (sup.length) superOf.set(r.uri, sup);
  }
  for (const b of BUILT_IN[kind]) if (b.parent && !superOf.has(b.uri)) superOf.set(b.uri, [b.parent]);

  // Entity classes: reach prov:Entity, or are neither activity nor agent.
  const reachesEntity = (c: string, seen = new Set<string>()): boolean => {
    if (c === KIND_ROOT.entity || BUILT_IN.entity.some((b) => b.uri === c)) return true;
    if (seen.has(c)) return false;
    seen.add(c);
    return (superOf.get(c) ?? []).some((p) => reachesEntity(p, seen));
  };
  const kindOf = (c: string): ClassKind | null => {
    if (META_CLASSES.has(c)) return null;
    if (closure.activity.has(c)) return 'activity';
    if (closure.agent.has(c)) return 'agent';
    return 'entity';
  };

  const candidates = new Set<string>([
    ...BUILT_IN[kind].map((b) => b.uri),
    ...declaredClasses.keys(),
    ...usedTypes.filter((u) => u.kind === kind).map((u) => u.t),
  ]);
  const members = [...candidates].filter((c) => {
    if (BUILT_IN[kind].some((b) => b.uri === c)) return true;
    const k = kindOf(c);
    if (k !== kind) return false;
    // Declared-but-unrelated classes (prov:Influence, prov:Role, ...) are
    // listed under entity only when they are in use or reach prov:Entity.
    if (kind === 'entity') return reachesEntity(c) || usedTypes.some((u) => u.t === c);
    return true;
  });
  const inTree = new Set(members);
  const root = KIND_ROOT[kind];

  const counts = await countByTypes(projectId, members);
  const activeProfile = new Map<string, { id: string; label: string | null; count: number }>();
  for (const p of profiles) {
    for (const c of p.targetClasses) {
      const cur = activeProfile.get(c) ?? { id: '', label: null, count: 0 };
      cur.count++;
      if (p.activeFor.includes(c)) Object.assign(cur, { id: p.id, label: p.label });
      activeProfile.set(c, cur);
    }
  }

  const nodes = new Map<string, ClassNode>();
  for (const c of members) {
    const row = declaredClasses.get(c);
    const builtIn = BUILT_IN[kind].find((b) => b.uri === c);
    const superClasses = superOf.get(c) ?? [];
    let parents = superClasses.filter((s) => inTree.has(s) && s !== c);
    if (!parents.length && c !== root) parents = [root];
    const profile = activeProfile.get(c);
    nodes.set(c, {
      uri: c,
      label:
        pickLiteral(row?.props[`${NS.rdfs}label`]) ?? pickLiteral(row?.props[`${NS.skos}prefLabel`]) ?? builtIn?.label ?? localName(c),
      comment: pickLiteral(row?.props[`${NS.rdfs}comment`]) ?? builtIn?.comment ?? null,
      parents,
      children: [],
      superClasses,
      depth: 0,
      builtIn: Boolean(builtIn),
      declared: Boolean(row),
      instanceCount: counts[c] ?? 0,
      totalInstanceCount: 0,
      profile: profile ? { ...profile } : null,
    });
  }
  for (const n of nodes.values()) for (const p of n.parents) nodes.get(p)?.children.push(n.uri);
  for (const n of nodes.values()) n.children.sort((a, b) => nodes.get(a)!.label.localeCompare(nodes.get(b)!.label));

  // Depth and totals with cycle protection.
  const visit = (uri: string, depth: number, path: Set<string>): number => {
    const n = nodes.get(uri)!;
    if (path.has(uri)) return 0;
    n.depth = Math.max(n.depth, depth);
    path.add(uri);
    const total = n.instanceCount + n.children.reduce((s, c) => s + visit(c, depth + 1, path), 0);
    path.delete(uri);
    n.totalInstanceCount = total;
    return total;
  };
  visit(root, 0, new Set());

  // Depth-first order so a flat list renders as an indented tree.
  const ordered: ClassNode[] = [];
  const seen = new Set<string>();
  const walk = (uri: string) => {
    if (seen.has(uri)) return;
    seen.add(uri);
    ordered.push(nodes.get(uri)!);
    nodes.get(uri)!.children.forEach(walk);
  };
  walk(root);
  for (const n of nodes.values()) if (!seen.has(n.uri)) walk(n.uri); // cycles not reachable from the root

  return { roots: [root], classes: ordered };
}

// ---------------------------------------------------------------------------
// Predicates
// ---------------------------------------------------------------------------

export type PredicateInfo = {
  uri: string;
  label: string;
  comment: string | null;
  domains: string[];
  ranges: string[];
  /** Suggested shape settings derived from rdfs:range. */
  suggested: { datatype?: string; nodeKind?: string; class?: string };
  source: 'project' | 'builtin' | 'profile';
};

const XSD_RANGES = new Set(
  ['string', 'dateTime', 'date', 'integer', 'decimal', 'boolean', 'anyURI'].map((n) => NS.xsd + n).concat(`${NS.rdf}langString`)
);

/** Predicates offered in the form settings editor (histact:predicateListOrder in the overlay). */
const BUILT_IN_PREDICATES = listedPredicates();

export async function listPredicates(projectId: string, domain?: string | null): Promise<PredicateInfo[]> {
  const [rows, shapes] = await Promise.all([
    prisma.resource.findMany({
      where: {
        projectId,
        deletedAt: null,
        kind: 'schema',
        types: { hasSome: [`${NS.rdf}Property`, `${NS.owl}ObjectProperty`, `${NS.owl}DatatypeProperty`] },
      },
      select: { uri: true, types: true, props: true },
    }),
    prisma.resource.findMany({
      where: { projectId, deletedAt: null, kind: { in: ['profile', 'other'] } },
      select: { props: true },
    }),
  ]);
  const out = new Map<string, PredicateInfo>();
  for (const r of rows) {
    const props = r.props as Props;
    const ranges = uriValues(props, `${NS.rdfs}range`);
    const suggested: PredicateInfo['suggested'] = {};
    const xsd = ranges.find((x) => XSD_RANGES.has(x));
    if (xsd) suggested.datatype = xsd;
    else if (ranges.length || r.types.includes(`${NS.owl}ObjectProperty`)) {
      suggested.nodeKind = `${NS.sh}IRI`;
      if (ranges[0] && !ranges[0].startsWith(NS.rdfs)) suggested.class = ranges[0];
    }
    out.set(r.uri, {
      uri: r.uri,
      label: pickLiteral(props[`${NS.rdfs}label`]) ?? localName(r.uri),
      comment: pickLiteral(props[`${NS.rdfs}comment`]),
      domains: uriValues(props, `${NS.rdfs}domain`),
      ranges,
      suggested,
      source: 'project',
    });
  }
  // 項目テンプレート first, then the other built-ins; names follow the glossary.
  for (const t of FIELD_TEMPLATES) {
    if (!t.path || out.has(t.path)) continue;
    const { datatype, nodeKind, class: cls } = kindShape(t.kind);
    const suggested: PredicateInfo['suggested'] = {};
    if (datatype) suggested.datatype = datatype;
    if (nodeKind) suggested.nodeKind = nodeKind;
    if (cls) suggested.class = cls;
    out.set(t.path, { uri: t.path, label: t.name.ja, comment: null, domains: [], ranges: [], suggested, source: 'builtin' });
  }
  for (const { uri, label, suggested } of BUILT_IN_PREDICATES) {
    if (!out.has(uri)) out.set(uri, { uri, label: PREDICATE_TERMS[uri]?.ja ?? label ?? localName(uri), comment: null, domains: [], ranges: [], suggested: { ...suggested }, source: 'builtin' });
  }
  for (const s of shapes) {
    const props = s.props as Props;
    const path = uriValues(props, `${NS.sh}path`)[0];
    if (!path || out.has(path)) continue;
    out.set(path, {
      uri: path,
      label: pickLiteral(props[`${NS.sh}name`]) ?? localName(path),
      comment: null,
      domains: [],
      ranges: [],
      suggested: {},
      source: 'profile',
    });
  }
  let list = [...out.values()];
  if (domain) list = list.filter((p) => p.domains.length === 0 || p.domains.includes(domain));
  const rank = { project: 0, builtin: 1, profile: 2 } as const;
  return list.sort((a, b) => rank[a.source] - rank[b.source] || a.label.localeCompare(b.label));
}
