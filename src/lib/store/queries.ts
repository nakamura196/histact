/**
 * Read models for the browse API (class hierarchies, by-type lists, resource
 * detail, timeline, PROV network), computed from the Postgres store.
 *
 * Every function issues a small, fixed number of queries regardless of the
 * number of rows (labels of referenced resources are fetched in one batch).
 */
import { Prisma, type ResourceKind } from '@prisma/client';
import { prisma } from '@/lib/db';
import { CLASS_LABELS, PREDICATE_LABELS, curie, expandCurie } from '@/lib/rdf/display';
import { NS, RDF_TYPE, localName, type Props, type RdfTerm } from '@/lib/rdf/terms';
import {
  getResourceById,
  getResourceByUri,
  getResourcesByUris,
  listReferencing,
  type ResourceRow,
} from '@/lib/store/resources';
import { compareDates, writtenDateText } from '@/lib/dates';
import { KIND_ROOT_CLASS, browseTreeClasses } from '@/lib/ontology';

export type TreeKind = 'activity' | 'entity' | 'agent';

const P = NS.prov;
const S = NS.schema;
const RDFS_SUBCLASS = `${NS.rdfs}subClassOf`;
const RDFS_LABEL = `${NS.rdfs}label`;

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

/** Prefer a Japanese literal, then an untagged one, then English, then any. */
function pickLiteral(terms: RdfTerm[] | undefined): { value: string; ja: boolean } | null {
  const lits = (terms ?? []).filter((t): t is Extract<RdfTerm, { type: 'literal' }> => t.type === 'literal');
  if (!lits.length) return null;
  const by = (f: (t: (typeof lits)[number]) => boolean) => lits.find(f);
  const ja = by((t) => t['xml:lang']?.toLowerCase().startsWith('ja') ?? false);
  if (ja) return { value: ja.value.trim(), ja: true };
  const t = by((x) => !x['xml:lang']) ?? by((x) => x['xml:lang']?.toLowerCase().startsWith('en') ?? false) ?? lits[0];
  return { value: t.value.trim(), ja: false };
}

/**
 * Label of a vocabulary term: the project's Japanese rdfs:label, else the
 * built-in Japanese label, else the project's other rdfs:label, else the
 * local name.
 */
function termLabel(uri: string, props: Props | undefined, builtin: Record<string, string>): string {
  const own = pickLiteral(props?.[RDFS_LABEL]);
  if (own?.ja && own.value) return own.value;
  return builtin[uri] ?? (own?.value || localName(uri));
}

const firstLiteral = (props: Props, ...predicates: string[]): string | null => {
  for (const p of predicates) {
    const v = pickLiteral(props[p]);
    if (v?.value) return v.value;
  }
  return null;
};

export function descriptionOf(props: Props): string | null {
  return firstLiteral(props, `${S}description`, `${NS.dcterms}description`, `${NS.rdfs}comment`);
}

/** Label for an instance: rdfs:label / schema:name, else description (50 chars), else local name. */
export function displayLabel(r: { uri: string; label: string | null; props: Props }): string {
  if (r.label) return r.label;
  const d = descriptionOf(r.props);
  if (d) return d.length > 50 ? `${d.slice(0, 50)}…` : d;
  return localName(r.uri);
}

// ---------------------------------------------------------------------------
// Class hierarchy
// ---------------------------------------------------------------------------

type BuiltinClass = { uri: string; parent: string | null };

/**
 * Classes listed in 種類別の一覧 even without records: histact:browseOrder in
 * ontology/histact-overlay.ttl, parents from HisRePO.ttl (src/lib/ontology).
 */
const BUILTIN_TREES: Record<TreeKind, BuiltinClass[]> = {
  activity: browseTreeClasses('activity'),
  entity: browseTreeClasses('entity'),
  agent: browseTreeClasses('agent'),
};

/** Ids used by the previous (hardcoded) API that are not plain local names. */
const LEGACY_IDS: Record<string, string> = {
  SchemaPerson: `${S}Person`,
  SchemaOrganization: `${S}Organization`,
};

export const TREE_ROOTS: Record<TreeKind, string> = KIND_ROOT_CLASS;

export type ClassNode = {
  /** URL-safe identifier: local name if unique in the tree, else prefixed name, else the IRI. */
  id: string;
  uri: string;
  curie: string | null;
  localName: string;
  label: string;
  /** `id` of the parent node (null for the root). */
  parent: string | null;
  parentUri: string | null;
  depth: number;
  /** Resources typed with exactly this class. */
  count: number;
  /** Distinct resources typed with this class or any subclass. */
  totalCount: number;
  /** Part of the built-in PROV / HisRePO defaults. */
  builtin: boolean;
  /** Declared (rdfs:subClassOf or rdfs:label) in the project's own schema. */
  declared: boolean;
  /** Used by instances but has no known superclass; placed under the root. */
  inferred: boolean;
};

export type ClassTree = { kind: TreeKind; root: string; nodes: ClassNode[]; byUri: Map<string, ClassNode> };

export async function getClassTree(projectId: string, kind: TreeKind): Promise<ClassTree> {
  const [schemaRows, combos] = await Promise.all([
    prisma.$queryRaw<Array<{ uri: string; sc: RdfTerm[] | null; lb: RdfTerm[] | null }>>`
      SELECT uri, props -> ${RDFS_SUBCLASS} AS sc, props -> ${RDFS_LABEL} AS lb
      FROM resources
      WHERE project_id = ${projectId} AND kind = 'schema' AND deleted_at IS NULL
        AND (props ? ${RDFS_SUBCLASS} OR props ? ${RDFS_LABEL})`,
    prisma.$queryRaw<Array<{ types: string[]; n: number }>>`
      SELECT types, COUNT(*)::int AS n
      FROM resources
      WHERE project_id = ${projectId} AND kind = ${kind}::"ResourceKind" AND deleted_at IS NULL
      GROUP BY types`,
  ]);

  const root = TREE_ROOTS[kind];
  const builtins = BUILTIN_TREES[kind];
  const builtinSet = new Set(builtins.map((b) => b.uri));

  // Parents: project statements first, then the built-in defaults, so that
  // e.g. `hisrepo:Interpreting rdfs:subClassOf hico:InterpretationAct` in a
  // project does not drop Interpreting out of the activity tree.
  const parents = new Map<string, string[]>();
  const declaredLabels = new Map<string, Props>();
  const declared = new Set(schemaRows.map((r) => r.uri));
  const addParent = (cls: string, parent: string) => {
    const list = parents.get(cls) ?? [];
    if (!list.includes(parent)) list.push(parent);
    parents.set(cls, list);
  };
  for (const r of schemaRows) {
    for (const t of r.sc ?? []) if (t.type === 'uri') addParent(r.uri, t.value);
    if (r.lb) declaredLabels.set(r.uri, { [RDFS_LABEL]: r.lb });
  }
  for (const b of builtins) if (b.parent) addParent(b.uri, b.parent);

  // Classes that reach the root through rdfs:subClassOf (fixed point; cycle-safe).
  const reachesRoot = new Set<string>([root]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const [cls, ps] of parents) {
      if (!reachesRoot.has(cls) && ps.some((p) => reachesRoot.has(p))) {
        reachesRoot.add(cls);
        changed = true;
      }
    }
  }
  const inTree = (cls: string) => reachesRoot.has(cls);

  const instanceTypes = new Set(combos.flatMap((c) => c.types));
  const members = new Set<string>([root, ...builtins.map((b) => b.uri)]);
  for (const cls of parents.keys()) if (inTree(cls)) members.add(cls);
  const inferred = new Set<string>();
  for (const t of instanceTypes) {
    if (members.has(t)) continue;
    members.add(t);
    if (!inTree(t)) inferred.add(t);
  }

  const treeParent = new Map<string, string | null>();
  for (const cls of members) {
    if (cls === root) treeParent.set(cls, null);
    else if (inferred.has(cls)) treeParent.set(cls, root);
    else treeParent.set(cls, (parents.get(cls) ?? []).find((p) => p !== cls && members.has(p) && inTree(p)) ?? root);
  }

  // Ancestors (including self) for exact subtree counts.
  const ancestors = (cls: string): string[] => {
    const out: string[] = [];
    for (let c: string | null | undefined = cls; c && !out.includes(c); c = treeParent.get(c)) out.push(c);
    return out;
  };
  const count = new Map<string, number>();
  const total = new Map<string, number>();
  for (const { types, n } of combos) {
    const hit = new Set<string>();
    for (const t of new Set(types)) {
      count.set(t, (count.get(t) ?? 0) + n);
      for (const a of ancestors(t)) hit.add(a);
    }
    for (const a of hit) total.set(a, (total.get(a) ?? 0) + n);
  }

  // Children in built-in order first, then by label.
  const builtinOrder = new Map(builtins.map((b, i) => [b.uri, i]));
  const labelOf = (uri: string) => termLabel(uri, declaredLabels.get(uri), CLASS_LABELS);
  const children = new Map<string, string[]>();
  for (const [cls, parent] of treeParent) {
    if (parent) children.set(parent, [...(children.get(parent) ?? []), cls]);
  }
  const sortKey = (a: string, b: string) => {
    const ia = builtinOrder.get(a) ?? Infinity;
    const ib = builtinOrder.get(b) ?? Infinity;
    return ia !== ib ? ia - ib : labelOf(a).localeCompare(labelOf(b), 'ja');
  };

  const ordered: Array<{ uri: string; depth: number }> = [];
  const visit = (cls: string, depth: number, path: Set<string>) => {
    if (path.has(cls)) return;
    ordered.push({ uri: cls, depth });
    const next = new Set(path).add(cls);
    for (const c of (children.get(cls) ?? []).sort(sortKey)) visit(c, depth + 1, next);
  };
  visit(root, 0, new Set());

  // Ids: built-ins claim bare local names first.
  const ids = new Map<string, string>();
  const taken = new Set<string>();
  const claimOrder = [...ordered.map((o) => o.uri)].sort((a, b) => sortKey(a, b) || a.localeCompare(b));
  for (const uri of claimOrder) {
    const ln = localName(uri);
    let id = ln;
    if (taken.has(id) || LEGACY_IDS[id]) id = curie(uri) ?? uri;
    if (taken.has(id)) id = uri;
    ids.set(uri, id);
    taken.add(id);
  }

  const nodes: ClassNode[] = ordered.map(({ uri, depth }) => {
    const parentUri = treeParent.get(uri) ?? null;
    return {
      id: ids.get(uri)!,
      uri,
      curie: curie(uri),
      localName: localName(uri),
      label: labelOf(uri),
      parent: parentUri ? ids.get(parentUri)! : null,
      parentUri,
      depth,
      count: count.get(uri) ?? 0,
      totalCount: total.get(uri) ?? 0,
      builtin: builtinSet.has(uri),
      declared: declared.has(uri),
      inferred: inferred.has(uri),
    };
  });
  return { kind, root, nodes, byUri: new Map(nodes.map((n) => [n.uri, n])) };
}

/**
 * Resolve the `[type]` path segment of by-type routes: a node id, a legacy
 * id (SchemaPerson), a prefixed name, a full IRI, or a local name.
 */
export function resolveClass(tree: ClassTree, segment: string): { uri: string; node: ClassNode | null } | null {
  let value = segment;
  try {
    if (/%[0-9a-f]{2}/i.test(value)) value = decodeURIComponent(value);
  } catch {
    /* keep as is */
  }
  const byId = tree.nodes.find((n) => n.id === value);
  if (byId) return { uri: byId.uri, node: byId };
  const legacy = LEGACY_IDS[value];
  const iri = legacy ?? (/^https?:\/\//.test(value) ? value : expandCurie(value));
  if (iri) return { uri: iri, node: tree.byUri.get(iri) ?? null };
  const byLocal = tree.nodes.find((n) => n.localName === value);
  return byLocal ? { uri: byLocal.uri, node: byLocal } : null;
}

export function subtreeUris(tree: ClassTree, uri: string): string[] {
  const out = [uri];
  for (let i = 0; i < out.length; i++) {
    for (const n of tree.nodes) if (n.parentUri === out[i] && !out.includes(n.uri)) out.push(n.uri);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Instance summaries (by-type lists)
// ---------------------------------------------------------------------------

/** A value of a property, with the referenced resource resolved when it is in the project. */
export type ValueRef = {
  value: string;
  isUri: boolean;
  label: string | null;
  resourceId: string | null;
  kind: ResourceKind | null;
  types: string[];
  /** Not stored on this record: read from the inverse property on the other record (see INVERSE_PREDICATES). */
  inferred?: boolean;
};

/**
 * Inverse pairs declared in PROV-O (owl:inverseOf). A record made from an activity's できた成果
 * field carries only the activity's prov:generated; its page still lists the activity under
 * どの作業から生まれたか (prov:wasGeneratedBy). Shown only — never written to the other record
 * (docs/design/architecture.md 「逆向きのつながりの表示」).
 */
export const INVERSE_PREDICATES: Readonly<Record<string, string>> = {
  [`${P}generated`]: `${P}wasGeneratedBy`,
  [`${P}wasGeneratedBy`]: `${P}generated`,
  [`${P}influenced`]: `${P}wasInfluencedBy`,
  [`${P}wasInfluencedBy`]: `${P}influenced`,
  [`${P}invalidated`]: `${P}wasInvalidatedBy`,
  [`${P}wasInvalidatedBy`]: `${P}invalidated`,
};

/** `date`: also returns `<name>Text`, the text the date was written as (天保5年). */
type FieldSpec = { name: string; predicates: string[]; multi: boolean; date?: boolean };

const FIELDS: Record<TreeKind, FieldSpec[]> = {
  activity: [
    { name: 'startTime', predicates: [`${P}startedAtTime`], multi: false, date: true },
    { name: 'endTime', predicates: [`${P}endedAtTime`], multi: false, date: true },
    { name: 'location', predicates: [`${P}atLocation`], multi: true },
    { name: 'associatedWith', predicates: [`${P}wasAssociatedWith`], multi: true },
    { name: 'used', predicates: [`${P}used`], multi: true },
  ],
  entity: [
    { name: 'generatedAtTime', predicates: [`${P}generatedAtTime`], multi: false, date: true },
    { name: 'dateCreated', predicates: [`${S}dateCreated`], multi: false, date: true },
    { name: 'wasGeneratedBy', predicates: [`${P}wasGeneratedBy`], multi: true },
    { name: 'wasDerivedFrom', predicates: [`${P}wasDerivedFrom`], multi: true },
    { name: 'wasAttributedTo', predicates: [`${P}wasAttributedTo`], multi: true },
  ],
  agent: [
    { name: 'name', predicates: [`${S}name`, `${NS.foaf}name`], multi: false },
    { name: 'affiliation', predicates: [`${S}affiliation`], multi: true },
  ],
};

export type InstanceSummary = {
  uri: string;
  /** Local name of the IRI (kept for compatibility). */
  id: string;
  resourceId: string;
  kind: ResourceKind;
  types: string[];
  label: string | null;
  displayLabel: string;
  description: string | null;
  version: number;
  updatedAt: string;
  /**
   * Kind-specific fields. Single-valued: `field: string | null`.
   * Multi-valued: `field` = first value (compat) and `fieldList: ValueRef[]`.
   */
  [field: string]: unknown;
};

function termsOf(props: Props, predicates: string[]): RdfTerm[] {
  return predicates.flatMap((p) => props[p] ?? []);
}

function toRef(t: RdfTerm, lookup: Map<string, ResourceRow>): ValueRef {
  const r = t.type === 'uri' ? lookup.get(t.value) : undefined;
  return {
    value: t.value,
    isUri: t.type === 'uri',
    label: r ? displayLabel(r) : null,
    resourceId: r?.id ?? null,
    kind: r?.kind ?? null,
    types: r?.types ?? [],
  };
}

export type ListOptions = { includeSubclasses: boolean; limit: number; offset: number };

export async function listInstancesByType(
  projectId: string,
  kind: TreeKind,
  typeUris: string[],
  opts: ListOptions
): Promise<{ total: number; items: InstanceSummary[] }> {
  const where: Prisma.ResourceWhereInput = { projectId, kind, deletedAt: null, types: { hasSome: typeUris } };
  let total: number;
  let rows: ResourceRow[];
  if (kind === 'activity') {
    // Work records sort by start date in time order. The stored lexical forms do not sort as text
    // ("-0099" < "-0043", but 100 BC is earlier; the column collation also ignores "-"), so the
    // keys are sorted here and only the page is loaded (src/lib/dates dateSortKey).
    const keys = await prisma.resource.findMany({ where, select: { id: true, startedAt: true, label: true, uri: true } });
    keys.sort(
      (a, b) =>
        compareDates(a.startedAt, b.startedAt) ||
        (a.label === null ? (b.label === null ? 0 : 1) : b.label === null ? -1 : a.label < b.label ? -1 : a.label > b.label ? 1 : 0) ||
        (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0)
    );
    const page = keys.slice(opts.offset, opts.offset + opts.limit).map((k) => k.id);
    const loaded = (await prisma.resource.findMany({ where: { id: { in: page } } })) as unknown as ResourceRow[];
    const byId = new Map(loaded.map((r) => [r.id, r]));
    total = keys.length;
    rows = page.map((id) => byId.get(id)).filter((r): r is ResourceRow => !!r);
  } else {
    const orderBy: Prisma.ResourceOrderByWithRelationInput[] = [{ label: { sort: 'asc', nulls: 'last' } }, { uri: 'asc' }];
    const [count, rawRows] = await Promise.all([
      prisma.resource.count({ where }),
      prisma.resource.findMany({ where, orderBy, skip: opts.offset, take: opts.limit }),
    ]);
    total = count;
    rows = rawRows as unknown as ResourceRow[];
  }
  const specs = FIELDS[kind];

  const refUris = new Set<string>();
  for (const r of rows) {
    for (const f of specs) if (f.multi) for (const t of termsOf(r.props, f.predicates)) if (t.type === 'uri') refUris.add(t.value);
  }
  // どの作業から生まれたか also lists activities that state prov:generated for the record (inferred).
  const generatedBy = new Map<string, string[]>();
  if (kind === 'entity' && rows.length) {
    const found = await prisma.$queryRaw<Array<{ activity: string; target: string }>>`
      SELECT r.uri AS activity, t->>'value' AS target
      FROM resources r, jsonb_array_elements(COALESCE(r.props -> ${`${P}generated`}::text, '[]'::jsonb)) t
      WHERE r.project_id = ${projectId} AND r.deleted_at IS NULL AND r.kind = 'activity'
        AND t->>'value' = ANY(${rows.map((r) => r.uri)})`;
    for (const f of found) {
      generatedBy.set(f.target, [...(generatedBy.get(f.target) ?? []), f.activity]);
      refUris.add(f.activity);
    }
  }
  const lookup = await getResourcesByUris(projectId, [...refUris]);

  const items = rows.map((r) => {
    const item: InstanceSummary = {
      uri: r.uri,
      id: localName(r.uri),
      resourceId: r.id,
      kind: r.kind,
      types: r.types,
      label: r.label,
      displayLabel: displayLabel(r),
      description: descriptionOf(r.props),
      version: r.version,
      updatedAt: r.updatedAt.toISOString(),
    };
    for (const f of specs) {
      const terms = termsOf(r.props, f.predicates);
      item[f.name] = terms[0]?.value ?? null;
      if (f.date) item[`${f.name}Text`] = writtenDateText(r.props, f.predicates[0], terms[0]?.value) ?? null;
      if (f.multi) {
        const list = terms.map((t) => toRef(t, lookup));
        if (f.name === 'wasGeneratedBy') {
          for (const a of generatedBy.get(r.uri) ?? []) {
            if (!list.some((v) => v.value === a)) list.push({ ...toRef({ type: 'uri', value: a }, lookup), inferred: true });
          }
          item[f.name] = list[0]?.value ?? null;
        }
        item[`${f.name}List`] = list;
      }
    }
    return item;
  });
  return { total, items };
}

// ---------------------------------------------------------------------------
// Resource detail
// ---------------------------------------------------------------------------

export type PropertyItem = {
  predicate: string;
  predicateLabel: string;
  predicateCurie: string | null;
  value: string;
  valueLabel: string | null;
  isUri: boolean;
  termType: RdfTerm['type'];
  datatype: string | null;
  lang: string | null;
  valueResourceId: string | null;
  valueKind: ResourceKind | null;
  valueTypes: string[];
};

/** A value shown under a property that the record does not store: the other record states the inverse. */
export type InferredPropertyItem = PropertyItem & {
  inferred: true;
  /** The property as stored on the other record (e.g. prov:generated on the activity). */
  inverseOf: string;
};

export type IncomingRelation = {
  uri: string;
  resourceId: string;
  kind: ResourceKind;
  predicate: string;
  predicateLabel: string;
  predicateCurie: string | null;
  type: string | null;
  typeLabel: string | null;
  types: string[];
  label: string;
  description: string | null;
};

export type RelatedItem = {
  relationType: 'generated' | 'used' | 'influenced';
  /** Which side states the triple: this activity (outgoing), the other resource (incoming), or both. */
  direction: 'outgoing' | 'incoming' | 'both';
  uri: string;
  resourceId: string | null;
  kind: ResourceKind | null;
  type: string | null;
  typeLabel: string | null;
  types: string[];
  label: string | null;
  description: string | null;
};

export type TypeInfo = { uri: string; label: string; curie: string | null };

export type ResourceDetail = {
  resourceId: string;
  uri: string;
  id: string;
  kind: ResourceKind;
  types: string[];
  typeInfo: TypeInfo[];
  /** First rdf:type (compat). */
  type: string | null;
  typeLabel: string | null;
  label: string;
  rawLabel: string | null;
  description: string | null;
  startedAt: string | null;
  endedAt: string | null;
  version: number;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  properties: PropertyItem[];
  /**
   * Values inferred from the inverse property on other records (prov:generated → prov:wasGeneratedBy …),
   * for display. Not part of `properties` and never written; the RDF export has only what was stored.
   */
  inferredProperties: InferredPropertyItem[];
  incomingRelations: IncomingRelation[];
  related?: { generated: RelatedItem[]; used: RelatedItem[]; influenced: RelatedItem[] };
};

export async function getResourceDetail(
  projectId: string,
  ref: { uri?: string | null; resourceId?: string | null }
): Promise<ResourceDetail | null> {
  let row: ResourceRow | null;
  let referencing: ResourceRow[];
  if (ref.resourceId) {
    row = await getResourceById(projectId, ref.resourceId);
    if (!row) return null;
    referencing = await listReferencing(projectId, row.uri);
  } else if (ref.uri) {
    [row, referencing] = await Promise.all([getResourceByUri(projectId, ref.uri), listReferencing(projectId, ref.uri)]);
    if (!row) return null;
  } else {
    return null;
  }
  const self = row;

  const incomingPairs: Array<{ subject: ResourceRow; predicate: string }> = [];
  for (const subject of referencing) {
    if (subject.id === self.id) continue;
    for (const [predicate, terms] of Object.entries(subject.props)) {
      if (terms.some((t) => t.type !== 'literal' && t.value === self.uri)) incomingPairs.push({ subject, predicate });
    }
  }

  const lookupUris = new Set<string>([RDF_TYPE, ...self.types]);
  for (const [p, terms] of Object.entries(self.props)) {
    lookupUris.add(p);
    for (const t of terms) if (t.type === 'uri') lookupUris.add(t.value);
  }
  for (const { subject, predicate } of incomingPairs) {
    lookupUris.add(predicate);
    if (INVERSE_PREDICATES[predicate]) lookupUris.add(INVERSE_PREDICATES[predicate]);
    subject.types.forEach((t) => lookupUris.add(t));
  }
  const lookup = await getResourcesByUris(projectId, [...lookupUris]);

  const predLabel = (p: string) => termLabel(p, lookup.get(p)?.props, PREDICATE_LABELS);
  const classLabel = (c: string) => termLabel(c, lookup.get(c)?.props, CLASS_LABELS);
  const refRow = (uri: string) => lookup.get(uri) ?? referencing.find((r) => r.uri === uri);

  const properties: PropertyItem[] = [];
  for (const t of self.types) {
    properties.push({
      predicate: RDF_TYPE,
      predicateLabel: predLabel(RDF_TYPE),
      predicateCurie: curie(RDF_TYPE),
      value: t,
      valueLabel: classLabel(t),
      isUri: true,
      termType: 'uri',
      datatype: null,
      lang: null,
      valueResourceId: lookup.get(t)?.id ?? null,
      valueKind: lookup.get(t)?.kind ?? null,
      valueTypes: lookup.get(t)?.types ?? [],
    });
  }
  for (const p of Object.keys(self.props).sort()) {
    for (const t of self.props[p]) {
      const target = t.type === 'uri' ? lookup.get(t.value) : undefined;
      properties.push({
        predicate: p,
        predicateLabel: predLabel(p),
        predicateCurie: curie(p),
        value: t.value,
        valueLabel: target ? displayLabel(target) : null,
        isUri: t.type === 'uri',
        termType: t.type,
        datatype: t.type === 'literal' ? (t.datatype ?? null) : null,
        lang: t.type === 'literal' ? (t['xml:lang'] ?? null) : null,
        valueResourceId: target?.id ?? null,
        valueKind: target?.kind ?? null,
        valueTypes: target?.types ?? [],
      });
    }
  }

  const inferredProperties: InferredPropertyItem[] = [];
  for (const { subject, predicate } of incomingPairs) {
    const inverse = INVERSE_PREDICATES[predicate];
    if (!inverse || subject.kind === 'profile') continue;
    if ((self.props[inverse] ?? []).some((t) => t.type !== 'literal' && t.value === subject.uri)) continue;
    if (inferredProperties.some((i) => i.predicate === inverse && i.value === subject.uri)) continue;
    inferredProperties.push({
      predicate: inverse,
      predicateLabel: predLabel(inverse),
      predicateCurie: curie(inverse),
      value: subject.uri,
      valueLabel: displayLabel(subject),
      isUri: true,
      termType: 'uri',
      datatype: null,
      lang: null,
      valueResourceId: subject.id,
      valueKind: subject.kind,
      valueTypes: subject.types,
      inferred: true,
      inverseOf: predicate,
    });
  }

  const incomingRelations: IncomingRelation[] = incomingPairs.map(({ subject, predicate }) => ({
    uri: subject.uri,
    resourceId: subject.id,
    kind: subject.kind,
    predicate,
    predicateLabel: predLabel(predicate),
    predicateCurie: curie(predicate),
    type: subject.types[0] ?? null,
    typeLabel: subject.types[0] ? classLabel(subject.types[0]) : null,
    types: subject.types,
    label: displayLabel(subject),
    description: descriptionOf(subject.props),
  }));

  const detail: ResourceDetail = {
    resourceId: self.id,
    uri: self.uri,
    id: localName(self.uri),
    kind: self.kind,
    types: self.types,
    typeInfo: self.types.map((t) => ({ uri: t, label: classLabel(t), curie: curie(t) })),
    type: self.types[0] ?? null,
    typeLabel: self.types[0] ? classLabel(self.types[0]) : null,
    label: displayLabel(self),
    rawLabel: self.label,
    description: descriptionOf(self.props),
    startedAt: self.startedAt,
    endedAt: self.endedAt,
    version: self.version,
    createdBy: self.createdBy,
    updatedBy: self.updatedBy,
    createdAt: self.createdAt.toISOString(),
    updatedAt: self.updatedAt.toISOString(),
    properties,
    inferredProperties,
    incomingRelations,
  };

  if (self.kind === 'activity') {
    const groups = { generated: new Map<string, RelatedItem>(), used: new Map<string, RelatedItem>(), influenced: new Map<string, RelatedItem>() };
    const add = (relationType: RelatedItem['relationType'], uri: string, direction: 'outgoing' | 'incoming') => {
      const existing = groups[relationType].get(uri);
      if (existing) {
        if (existing.direction !== direction) existing.direction = 'both';
        return;
      }
      const r = refRow(uri);
      groups[relationType].set(uri, {
        relationType,
        direction,
        uri,
        resourceId: r?.id ?? null,
        kind: r?.kind ?? null,
        type: r?.types[0] ?? null,
        typeLabel: r?.types[0] ? classLabel(r.types[0]) : null,
        types: r?.types ?? [],
        label: r ? displayLabel(r) : null,
        description: r ? descriptionOf(r.props) : null,
      });
    };
    const outgoing = (p: string) => (self.props[p] ?? []).filter((t) => t.type !== 'literal').map((t) => t.value);
    outgoing(`${P}generated`).forEach((u) => add('generated', u, 'outgoing'));
    outgoing(`${P}used`).forEach((u) => add('used', u, 'outgoing'));
    outgoing(`${P}influenced`).forEach((u) => add('influenced', u, 'outgoing'));
    for (const { subject, predicate } of incomingPairs) {
      if (predicate === `${P}wasGeneratedBy`) add('generated', subject.uri, 'incoming');
      if (predicate === `${P}wasInfluencedBy`) add('influenced', subject.uri, 'incoming');
    }
    detail.related = {
      generated: [...groups.generated.values()],
      used: [...groups.used.values()],
      influenced: [...groups.influenced.values()],
    };
  }
  return detail;
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

export type TimelineActivity = {
  uri: string;
  resourceId: string;
  type: string;
  typeUri: string;
  typeLabel: string;
  types: string[];
  label: string;
  description: string | null;
  startTime: string | null;
  endTime: string | null;
  /** The dates as written (天保5年), when they say more than the stored value. */
  startText: string | null;
  endText: string | null;
  hasDates: boolean;
  /** First associated agent (compat). */
  person: string | null;
  personName: string | null;
  agents: ValueRef[];
};

const primaryType = (types: string[], root: string) => types.find((t) => t !== root) ?? types[0] ?? root;

export async function getTimeline(projectId: string): Promise<TimelineActivity[]> {
  const rows = (await prisma.resource.findMany({
    where: { projectId, kind: 'activity', deletedAt: null },
  })) as unknown as ResourceRow[];
  const agentUris = new Set<string>();
  for (const r of rows) for (const t of r.props[`${P}wasAssociatedWith`] ?? []) if (t.type === 'uri') agentUris.add(t.value);
  const lookup = await getResourcesByUris(projectId, [...agentUris]);

  const items = rows.map((r): TimelineActivity => {
    const typeUri = primaryType(r.types, `${P}Activity`);
    const agents = (r.props[`${P}wasAssociatedWith`] ?? []).map((t) => toRef(t, lookup));
    return {
      uri: r.uri,
      resourceId: r.id,
      type: localName(typeUri),
      typeUri,
      typeLabel: CLASS_LABELS[typeUri] ?? localName(typeUri),
      types: r.types,
      label: displayLabel(r),
      description: descriptionOf(r.props),
      startTime: r.startedAt,
      endTime: r.endedAt,
      startText: writtenDateText(r.props, `${P}startedAtTime`, r.startedAt) ?? null,
      endText: writtenDateText(r.props, `${P}endedAtTime`, r.endedAt) ?? null,
      hasDates: Boolean(r.startedAt || r.endedAt),
      person: agents[0]?.value ?? null,
      personName: agents[0] ? (agents[0].label ?? localName(agents[0].value)) : null,
      agents,
    };
  });

  return items.sort((a, b) => {
    if (a.hasDates !== b.hasDates) return a.hasDates ? -1 : 1;
    // Time order, including years BC ("-0043" before "0014"; see dateSortKey).
    const byStart = compareDates(a.startTime ?? a.endTime, b.startTime ?? b.endTime);
    if (byStart) return byStart;
    const byEnd = compareDates(a.endTime, b.endTime);
    if (byEnd) return byEnd;
    return a.label.localeCompare(b.label, 'ja');
  });
}

// ---------------------------------------------------------------------------
// PROV network
// ---------------------------------------------------------------------------

/** Predicates drawn as edges; inverse forms are normalised to the first IRI. */
const EDGE_PREDICATES: Record<string, { canonical: string; reverse: boolean }> = Object.fromEntries([
  ...['used', 'wasGeneratedBy', 'wasAssociatedWith', 'wasAttributedTo', 'wasDerivedFrom', 'wasRevisionOf',
    'wasQuotedFrom', 'hadPrimarySource', 'wasInfluencedBy', 'wasInformedBy', 'wasInvalidatedBy', 'hadMember',
    'actedOnBehalfOf', 'wasStartedBy', 'wasEndedBy', 'atLocation'].map((n) => [`${P}${n}`, { canonical: `${P}${n}`, reverse: false }]),
  // Where a source is held (N-06: places and institutions are part of the connections).
  [`${S}holdingArchive`, { canonical: `${S}holdingArchive`, reverse: false }],
  // The argument (HisRePO): a relation record points from its source to its target, and a description
  // answers a question. Without these the graph of a relation record shows it alone, with no lines.
  ...['source', 'target', 'satisfies'].map((n) => [`${NS.hisrepo}${n}`, { canonical: `${NS.hisrepo}${n}`, reverse: false }]),
  [`${P}generated`, { canonical: `${P}wasGeneratedBy`, reverse: true }],
  [`${P}influenced`, { canonical: `${P}wasInfluencedBy`, reverse: true }],
  [`${P}invalidated`, { canonical: `${P}wasInvalidatedBy`, reverse: true }],
]);

/** Optional citation/CiTO predicates included only when `includeCitations` is requested (e.g. project-wide process graph). */
const CITATION_EDGE_PREDICATES: Record<string, { canonical: string; reverse: boolean }> = Object.fromEntries([
  [`${NS.hisrepo}citing`, { canonical: `${NS.hisrepo}citing`, reverse: false }],
  ...['supports', 'qualifies', 'disputes'].map((n) => [`http://purl.org/spar/cito/${n}`, { canonical: `http://purl.org/spar/cito/${n}`, reverse: false }]),
]);

export type NetworkNode = {
  id: string;
  resourceId: string;
  kind: ResourceKind;
  types: string[];
  typeLabel: string;
  label: string;
  urls?: string[];
  version?: string | null;
};
/**
 * `predicate` is the canonical direction (prov:wasGeneratedBy); `stated` lists how the records actually
 * store it (prov:generated on the activity, prov:wasGeneratedBy on the entity, or both).
 */
export type NetworkEdge = { id: string; source: string; target: string; predicate: string; label: string; stated: string[] };

export async function getProvNetwork(
  projectId: string,
  opts: { center?: string | null; depth: number; maxNodes: number; includeCitations?: boolean }
): Promise<{ nodes: NetworkNode[]; edges: NetworkEdge[]; truncated: boolean; center: string | null }> {
  const rows = await prisma.resource.findMany({
    where: { projectId, deletedAt: null, kind: { in: ['activity', 'entity', 'agent'] } },
    select: { id: true, uri: true, kind: true, types: true, label: true, props: true },
  });
  const byUri = new Map(rows.map((r) => [r.uri, { ...r, props: (r.props ?? {}) as Props }]));

  const edges = new Map<string, NetworkEdge>();
  const adj = new Map<string, Set<string>>();
  for (const r of byUri.values()) {
    for (const [p, terms] of Object.entries(r.props)) {
      const spec = EDGE_PREDICATES[p] ?? (opts.includeCitations ? CITATION_EDGE_PREDICATES[p] : undefined);
      if (!spec) continue;
      for (const t of terms) {
        if (t.type !== 'uri' || !byUri.has(t.value) || t.value === r.uri) continue;
        const [source, target] = spec.reverse ? [t.value, r.uri] : [r.uri, t.value];
        const id = `${source}|${spec.canonical}|${target}`;
        const edge = edges.get(id);
        if (!edge) {
          edges.set(id, { id, source, target, predicate: spec.canonical, label: PREDICATE_LABELS[spec.canonical] ?? localName(spec.canonical), stated: [p] });
        } else if (!edge.stated.includes(p)) {
          edge.stated.push(p);
        }
        for (const [a, b] of [[source, target], [target, source]]) {
          if (!adj.has(a)) adj.set(a, new Set());
          adj.get(a)!.add(b);
        }
      }
    }
  }

  let keep: Set<string>;
  let truncated = false;
  const center = opts.center && byUri.has(opts.center) ? opts.center : null;
  if (opts.center && !center) return { nodes: [], edges: [], truncated: false, center: null };
  if (center) {
    keep = new Set([center]);
    let frontier = [center];
    for (let d = 0; d < opts.depth && frontier.length; d++) {
      const next: string[] = [];
      for (const u of frontier) {
        for (const v of adj.get(u) ?? []) {
          if (keep.has(v)) continue;
          if (keep.size >= opts.maxNodes) {
            truncated = true;
            break;
          }
          keep.add(v);
          next.push(v);
        }
      }
      frontier = next;
    }
  } else {
    const connected = [...adj.keys()];
    truncated = connected.length > opts.maxNodes;
    keep = new Set(connected.slice(0, opts.maxNodes));
  }

  const nodes: NetworkNode[] = [...keep].map((uri) => {
    const r = byUri.get(uri)!;
    const t = primaryType(r.types, TREE_ROOTS[r.kind as TreeKind] ?? '');
    const urls = [
      ...(r.props[`${S}codeRepository`] ?? []),
      ...(r.props[`${S}url`] ?? []),
      ...(r.props[`${S}sameAs`] ?? []),
    ]
      .map((term) => term.value?.trim())
      .filter((v): v is string => Boolean(v && /^https?:\/\//i.test(v)));
    const version = r.props[`${S}version`]?.[0]?.value ?? null;
    return {
      id: uri,
      resourceId: r.id,
      kind: r.kind,
      types: r.types,
      typeLabel: t ? (CLASS_LABELS[t] ?? localName(t)) : r.kind,
      label: displayLabel(r),
      ...(urls.length > 0 ? { urls } : {}),
      ...(version ? { version } : {}),
    };
  });
  return {
    nodes,
    edges: [...edges.values()].filter((e) => keep.has(e.source) && keep.has(e.target)),
    truncated,
    center,
  };
}

// ---------------------------------------------------------------------------
// Query-string helpers
// ---------------------------------------------------------------------------

export function parsePaging(sp: URLSearchParams): { limit: number; offset: number } | { error: string } {
  const limitRaw = sp.get('limit');
  const offsetRaw = sp.get('offset');
  const limit = limitRaw === null ? 100 : Number(limitRaw);
  const offset = offsetRaw === null ? 0 : Number(offsetRaw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) return { error: 'limit は 1〜1000 の整数で指定してください' };
  if (!Number.isInteger(offset) || offset < 0) return { error: 'offset は 0 以上の整数で指定してください' };
  return { limit, offset };
}

export const isTruthyParam = (v: string | null) => v !== null && ['1', 'true', 'yes'].includes(v.toLowerCase());
