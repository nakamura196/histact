/**
 * SHACL profiles stored in the resources table (kind = 'profile').
 *
 * A profile is one sh:NodeShape row plus one row per sh:PropertyShape it
 * references through sh:property (IRI or blank-node subjects alike).
 *
 * ## Which profile is used when several target the same class (docs/api/profiles.md)
 *
 * `getProfileForClass(projectId, classUri)` picks, among the live NodeShapes
 * whose sh:targetClass is exactly `classUri`, the one with the most recent
 * `updatedAt` (ties: smallest IRI). Saving a profile therefore makes it the
 * one used by forms and by server-side validation for its class. The list
 * API reports this as `activeFor` / `sameTargetProfiles`, and the UI warns.
 * No subclass inference: a profile for hisrepo:Interpreting does not apply
 * to hisrepo:Colligating.
 */
import { Prisma } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '@/lib/db';
import {
  NS,
  RDFS_LABEL,
  firstValue,
  literal,
  localName,
  normalizeProvUri,
  projectGraphUri,
  termKey,
  uri as uriTerm,
  uriValues,
  type Props,
  type RdfTerm,
} from '@/lib/rdf/terms';
import { parseTurtle } from '@/lib/rdf/turtle';
import { DASH_SINGLE_LINE, matchTemplate } from '@/lib/profiles/standard/fields';
import { STANDARD_PROFILES, standardProfileInput } from '@/lib/profiles/standard/profiles';
import { classify, derivedColumns } from '@/lib/store/classify';
import { classLabel as glossaryClassLabel, type Locale } from '@/lib/ui/glossary';
import { parseProfileInput, type InputError, type ProfileInput, type PropertyInput } from '@/lib/store/profile-input';
import { NotFoundError, VersionConflictError, ensureProject } from '@/lib/store/resources';
import type { Profile, PropertyShape } from '@/types/activity';

const SH = NS.sh;
const NODE_SHAPE = `${SH}NodeShape`;
const PROPERTY_SHAPE = `${SH}PropertyShape`;
const RDFS_COMMENT = `${NS.rdfs}comment`;
const XSD_INTEGER = `${NS.xsd}integer`;
const XSD_BOOLEAN = `${NS.xsd}boolean`;
const SH_IN = `${SH}in`;
const RDF_FIRST = `${NS.rdf}first`;
const RDF_REST = `${NS.rdf}rest`;
const RDF_NIL = `${NS.rdf}nil`;
const RDF_PROPERTY = `${NS.rdf}Property`;

/**
 * PropertyShape plus the editor-managed extras. Profiles returned by
 * loadProfile() / getProfileForClass() carry these too, so forms can use them:
 *   in         sh:in values (「選択肢から選ぶ」), or undefined
 *   singleLine dash:singleLine (false = multi-line text, 「長い文章」), or null
 */
export type EditablePropertyShape = PropertyShape & { in?: string[]; singleLine?: boolean | null };
type ListLookup = (bnode: string) => Props | undefined;

type Tx = Prisma.TransactionClient;
/** One row per property shape is written sequentially; allow for a remote DB. */
const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 };
type ShapeRow = { id: string; uri: string; props: Props; version: number; types: string[]; updatedAt: Date; createdAt: Date };

const intOrNull = (props: Props, p: string) => {
  const v = firstValue(props, p);
  return v === null || Number.isNaN(parseInt(v, 10)) ? null : parseInt(v, 10);
};

/** Values of an RDF list (rdf:first / rdf:rest chain of blank-node rows). */
function readList(head: RdfTerm | undefined, lookup: ListLookup): string[] | null {
  if (!head) return null;
  const out: string[] = [];
  const seen = new Set<string>();
  let cur: RdfTerm | undefined = head;
  while (cur && cur.type === 'bnode' && !seen.has(cur.value)) {
    seen.add(cur.value);
    const node = lookup(cur.value);
    if (!node) break;
    const first = node[RDF_FIRST]?.[0];
    if (first) out.push(first.value);
    cur = node[RDF_REST]?.[0];
  }
  return out;
}

/** Load the blank-node rows of the lists starting at `heads` (one query per list position). */
async function loadListNodes(db: Tx | typeof prisma, projectId: string, heads: string[]): Promise<Map<string, Props>> {
  const nodes = new Map<string, Props>();
  let frontier = [...new Set(heads.filter((h) => h.startsWith('_:')))];
  for (let depth = 0; frontier.length && depth < 500; depth++) {
    const rows = await db.resource.findMany({ where: { projectId, uri: { in: frontier } }, select: { uri: true, props: true } });
    frontier = [];
    for (const r of rows) {
      const props = r.props as Props;
      nodes.set(r.uri, props);
      const rest = props[RDF_REST]?.[0];
      if (rest?.type === 'bnode' && !nodes.has(rest.value)) frontier.push(rest.value);
    }
  }
  return nodes;
}

const listHeadsOf = (propsList: Props[]) =>
  propsList.flatMap((p) => (p[SH_IN] ?? []).filter((t) => t.type === 'bnode').map((t) => t.value));

export function toPropertyShape(uri: string, props: Props, lookup: ListLookup = () => undefined): EditablePropertyShape | null {
  const path = firstValue(props, `${SH}path`);
  if (!path) return null;
  const options = readList(props[SH_IN]?.[0], lookup);
  const singleLine = firstValue(props, DASH_SINGLE_LINE);
  return {
    ...(options ? { in: options } : {}),
    singleLine: singleLine === null ? null : singleLine === 'true',
    uri,
    path: normalizeProvUri(path),
    name: firstValue(props, `${SH}name`) ?? path.split(/[/#]/).pop() ?? path,
    description: firstValue(props, `${SH}description`),
    datatype: firstValue(props, `${SH}datatype`),
    nodeKind: firstValue(props, `${SH}nodeKind`),
    class: firstValue(props, `${SH}class`),
    minCount: intOrNull(props, `${SH}minCount`),
    maxCount: intOrNull(props, `${SH}maxCount`),
    order: intOrNull(props, `${SH}order`),
  };
}

function sortShapes(a: PropertyShape, b: PropertyShape) {
  return (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name);
}

const propertyUrisOf = (props: Props) => (props[`${SH}property`] ?? []).map((t) => t.value);
const descriptionOf = (props: Props) => firstValue(props, RDFS_COMMENT) ?? firstValue(props, `${SH}description`);

export async function loadProfile(projectId: string, nodeShape: { uri: string; props: Props }): Promise<Profile> {
  const propertyUris = propertyUrisOf(nodeShape.props);
  const shapes = await prisma.resource.findMany({
    where: { projectId, uri: { in: propertyUris }, deletedAt: null },
    select: { uri: true, props: true },
  });
  const lists = await loadListNodes(prisma, projectId, listHeadsOf(shapes.map((s) => s.props as Props)));
  const properties = shapes
    .map((s) => toPropertyShape(s.uri, s.props as Props, (b) => lists.get(b)))
    .filter((p): p is PropertyShape => p !== null)
    .sort(sortShapes);
  return {
    uri: nodeShape.uri,
    label: firstValue(nodeShape.props, RDFS_LABEL) ?? '',
    targetClass: uriValues(nodeShape.props, `${SH}targetClass`)[0] ?? '',
    properties,
  };
}

async function liveNodeShapes(projectId: string, db: Tx | typeof prisma = prisma): Promise<ShapeRow[]> {
  const rows = await db.resource.findMany({
    where: { projectId, kind: 'profile', deletedAt: null, types: { has: NODE_SHAPE } },
    orderBy: [{ updatedAt: 'desc' }, { uri: 'asc' }],
    select: { id: true, uri: true, props: true, version: true, types: true, updatedAt: true, createdAt: true },
  });
  return rows.map((r) => ({ ...r, props: r.props as Props }));
}

/** The NodeShape used for `classUri`: most recently updated wins (see file header). */
export async function getProfileForClass(projectId: string, classUri: string): Promise<Profile | null> {
  const match = (await liveNodeShapes(projectId)).find((c) => uriValues(c.props, `${SH}targetClass`).includes(classUri));
  return match ? loadProfile(projectId, match) : null;
}

/** targetClass IRI -> id of the NodeShape that getProfileForClass() would pick. */
function activeByClass(shapes: ShapeRow[]): Map<string, string> {
  const active = new Map<string, string>();
  for (const s of shapes) {
    // `shapes` is already sorted by the selection rule, so the first one wins.
    for (const c of uriValues(s.props, `${SH}targetClass`)) if (!active.has(c)) active.set(c, s.id);
  }
  return active;
}

// ---------------------------------------------------------------------------
// Read models for the REST API
// ---------------------------------------------------------------------------

export type ProfileSummary = {
  id: string;
  uri: string;
  label: string | null;
  description: string | null;
  targetClass: string | null;
  targetClassLabel: string | null;
  targetClasses: string[];
  propertyCount: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  /** Classes for which this profile is the one used by forms / validation. */
  activeFor: string[];
  /** Other live profiles sharing at least one targetClass with this one. */
  sameTargetProfiles: Array<{ id: string; label: string | null; active: boolean }>;
  /** For shapes without sh:targetClass: a guess from labels like "hisrepo:Narrating". */
  suggestedTargetClass: string | null;
};

const LABEL_PREFIXES: Record<string, string> = { hisrepo: NS.hisrepo, hisrespo: NS.hisrepo, prov: NS.prov, schema: NS.schema, foaf: NS.foaf };

/** "hisrepo:Narrating" -> HisRePO#Narrating (legacy next-dydra shapes carried the class only in rdfs:label). */
export function suggestTargetClass(label: string | null): string | null {
  const m = label ? /^\s*([a-z]+):([A-Za-z][A-Za-z0-9_]*)\s*$/.exec(label) : null;
  const ns = m ? LABEL_PREFIXES[m[1].toLowerCase()] : undefined;
  return m && ns ? ns + m[2].charAt(0).toUpperCase() + m[2].slice(1) : null;
}

export type ProfileDetail = Profile & Omit<ProfileSummary, 'label' | 'targetClass' | 'targetClassLabel'> & {
  label: string;
  targetClass: string;
  /** sh:property IRIs that have no stored PropertyShape (dangling references). */
  missingPropertyShapes: string[];
};

function summarize(s: ShapeRow, all: ShapeRow[], active: Map<string, string>): ProfileSummary {
  const targetClasses = uriValues(s.props, `${SH}targetClass`);
  const same = all.filter(
    (o) => o.id !== s.id && uriValues(o.props, `${SH}targetClass`).some((c) => targetClasses.includes(c))
  );
  return {
    id: s.id,
    uri: s.uri,
    label: firstValue(s.props, RDFS_LABEL),
    description: descriptionOf(s.props),
    targetClass: targetClasses[0] ?? null,
    targetClassLabel: targetClasses[0] ? glossaryClassLabel(targetClasses[0], 'ja') : null,
    targetClasses,
    propertyCount: propertyUrisOf(s.props).length,
    version: s.version,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    activeFor: targetClasses.filter((c) => active.get(c) === s.id),
    suggestedTargetClass: targetClasses.length ? null : suggestTargetClass(firstValue(s.props, RDFS_LABEL)),
    sameTargetProfiles: same.map((o) => ({
      id: o.id,
      label: firstValue(o.props, RDFS_LABEL),
      active: uriValues(o.props, `${SH}targetClass`).some((c) => active.get(c) === o.id),
    })),
  };
}

export async function listProfiles(projectId: string): Promise<ProfileSummary[]> {
  const shapes = await liveNodeShapes(projectId);
  const active = activeByClass(shapes);
  return shapes
    .map((s) => summarize(s, shapes, active))
    .sort((a, b) => (a.label ?? '').localeCompare(b.label ?? '', 'ja') || a.uri.localeCompare(b.uri));
}

export async function getProfileDetail(projectId: string, id: string): Promise<ProfileDetail | null> {
  const shapes = await liveNodeShapes(projectId);
  const s = shapes.find((r) => r.id === id);
  if (!s) return null;
  const profile = await loadProfile(projectId, s);
  const found = new Set(profile.properties.map((p) => p.uri));
  return {
    ...summarize(s, shapes, activeByClass(shapes)),
    ...profile,
    missingPropertyShapes: propertyUrisOf(s.props).filter((u) => !found.has(u)),
  };
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

const MANAGED_PROPERTY_PREDICATES = ['path', 'name', 'description', 'datatype', 'nodeKind', 'class', 'minCount', 'maxCount', 'order'].map(
  (n) => SH + n
);
const bool = (v: boolean) => literal(String(v), XSD_BOOLEAN);
const MANAGED_NODE_PREDICATES = [RDFS_LABEL, RDFS_COMMENT, `${SH}description`, `${SH}targetClass`, `${SH}property`];

/** Keep the stored term when only its lexical form is being re-sent (preserves language tags). */
function keepOrNew(prev: RdfTerm[] | undefined, next: RdfTerm): RdfTerm[] {
  const same = prev?.length === 1 && prev[0].value === next.value && prev[0].type === next.type;
  return [same ? prev![0] : next];
}

function withManaged(base: Props, managed: string[], set: Record<string, RdfTerm | RdfTerm[] | null | undefined>): Props {
  const props: Props = {};
  for (const [p, v] of Object.entries(base)) if (!managed.includes(p)) props[p] = v;
  for (const [p, v] of Object.entries(set)) {
    if (v === null || v === undefined) continue;
    if (Array.isArray(v)) {
      if (v.length) props[p] = v;
    } else props[p] = keepOrNew(base[p], v);
  }
  return props;
}

/**
 * `inTerm`: head of the sh:in list to store (undefined = keep the stored one).
 * dash:singleLine is only touched when the input carries `singleLine`.
 */
function propertyShapeProps(base: Props, input: PropertyInput, inTerm?: RdfTerm | null): Props {
  const int = (n: number | null | undefined) => (typeof n === 'number' ? literal(String(n), XSD_INTEGER) : null);
  const managed = [...MANAGED_PROPERTY_PREDICATES];
  const extra: Record<string, RdfTerm | null> = {};
  if (inTerm !== undefined) {
    managed.push(SH_IN);
    extra[SH_IN] = inTerm;
  }
  if (input.singleLine !== undefined) {
    managed.push(DASH_SINGLE_LINE);
    extra[DASH_SINGLE_LINE] = typeof input.singleLine === 'boolean' ? bool(input.singleLine) : null;
  }
  return withManaged(base, managed, {
    ...extra,
    [`${SH}path`]: uriTerm(input.path),
    [`${SH}name`]: literal(input.name),
    [`${SH}description`]: input.description ? literal(input.description) : null,
    [`${SH}datatype`]: input.datatype ? uriTerm(input.datatype) : null,
    [`${SH}nodeKind`]: input.nodeKind ? uriTerm(input.nodeKind) : null,
    [`${SH}class`]: input.class ? uriTerm(input.class) : null,
    [`${SH}minCount`]: int(input.minCount),
    [`${SH}maxCount`]: int(input.maxCount),
    [`${SH}order`]: int(input.order),
  });
}

function nodeShapeProps(base: Props, input: ProfileInput, propertyUris: string[]): Props {
  return withManaged(base, MANAGED_NODE_PREDICATES, {
    [RDFS_LABEL]: literal(input.label),
    [RDFS_COMMENT]: input.description ? literal(input.description) : null,
    [`${SH}targetClass`]: input.targetClass ? [uriTerm(input.targetClass)] : [],
    [`${SH}property`]: propertyUris.map((u) => (u.startsWith('_:') ? { type: 'bnode' as const, value: u } : uriTerm(u))),
  });
}

function sameProps(a: Props, b: Props): boolean {
  const norm = (p: Props) =>
    JSON.stringify(
      Object.keys(p)
        .filter((k) => p[k].length)
        .sort()
        .map((k) => [k, p[k].map(termKey).sort()])
    );
  return norm(a) === norm(b);
}

export function profileIri(projectId: string, uuid: string) {
  return `${projectGraphUri(projectId)}profiles/${uuid}`;
}

/** Write `values` as a new RDF list (blank-node rows) and return its head. */
async function writeList(tx: Tx, projectId: string, values: string[], userId: string): Promise<RdfTerm> {
  if (!values.length) return uriTerm(RDF_NIL);
  const id = uuidv4();
  const node = (i: number) => `_:in-${id}-${i}`;
  for (const [i, v] of values.entries()) {
    const rest = i === values.length - 1 ? uriTerm(RDF_NIL) : { type: 'bnode' as const, value: node(i + 1) };
    await insertRow(tx, projectId, uuidv4(), node(i), [], { [RDF_FIRST]: [literal(v)], [RDF_REST]: [rest] }, userId);
  }
  return { type: 'bnode', value: node(0) };
}

/** Remove the rows of a list that no other live row points at (lists carry no history of their own). */
async function dropList(tx: Tx, projectId: string, head: RdfTerm | undefined, lists: Map<string, Props>, exceptUri: string) {
  if (head?.type !== 'bnode') return;
  const referrers = await tx.$queryRaw<Array<{ uri: string }>>`
    SELECT uri FROM resources
    WHERE project_id = ${projectId} AND deleted_at IS NULL AND uri <> ${exceptUri}
      AND props @? ('$.*[*] ? (@.value == ' || to_json(${head.value}::text)::text || ')')::jsonpath`;
  if (referrers.length) return;
  const uris: string[] = [];
  let cur: RdfTerm | undefined = head;
  while (cur?.type === 'bnode' && !uris.includes(cur.value)) {
    uris.push(cur.value);
    cur = lists.get(cur.value)?.[RDF_REST]?.[0];
  }
  await tx.resource.deleteMany({ where: { projectId, uri: { in: uris }, kind: 'other', revisions: { none: {} } } });
}

const sameList = (a: string[] | null, b: string[] | null | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** Namespace of predicates minted for a project (「入力項目の設定」 fields without a well-known predicate). */
export function projectTermsNamespace(projectId: string) {
  return `${projectGraphUri(projectId)}terms/`;
}

/**
 * Give every property without a path a predicate:
 *   1. a well-known predicate when the name matches a 項目テンプレート (所蔵 → schema:holdingArchive),
 *   2. an existing project term with the same rdfs:label,
 *   3. a new project term <graph>terms/field-<n>, stored as an rdf:Property with rdfs:label.
 * A predicate already used by another property of the same profile is never reused.
 */
async function resolvePaths(tx: Tx, projectId: string, properties: PropertyInput[], userId: string) {
  const pending = properties.filter((p) => !p.path);
  if (!pending.length) return;
  const used = new Set(properties.map((p) => p.path).filter(Boolean));
  const ns = projectTermsNamespace(projectId);
  const terms = (await tx.resource.findMany({ where: { projectId, uri: { startsWith: ns } }, select: { uri: true, props: true, deletedAt: true } })).map(
    (r) => ({ uri: r.uri, props: r.props as Props, live: r.deletedAt === null })
  );
  let n = Math.max(0, ...terms.map((t) => Number(/\/field-(\d+)$/.exec(t.uri)?.[1] ?? 0)));
  for (const p of pending) {
    const template = matchTemplate(p.name);
    if (template?.path && !used.has(template.path)) {
      p.path = template.path;
    } else {
      const same = terms.find((t) => t.live && !used.has(t.uri) && (t.props[RDFS_LABEL] ?? []).some((l) => l.value === p.name));
      if (same) p.path = same.uri;
      else {
        const uri = `${ns}field-${++n}`;
        const props: Props = { [RDFS_LABEL]: [literal(p.name)] };
        if (p.description) props[RDFS_COMMENT] = [literal(p.description)];
        await insertRow(tx, projectId, uuidv4(), uri, [RDF_PROPERTY], props, userId);
        terms.push({ uri, props, live: true });
        p.path = uri;
      }
    }
    used.add(p.path);
  }
}

async function insertRow(tx: Tx, projectId: string, id: string, uri: string, types: string[], props: Props, userId: string) {
  await tx.resource.create({
    data: {
      id,
      projectId,
      uri,
      kind: classify(types),
      types,
      props: props as Prisma.InputJsonValue,
      ...derivedColumns(props),
      createdBy: userId,
      updatedBy: userId,
    },
  });
}

async function updateRow(tx: Tx, row: ShapeRow, types: string[], props: Props, userId: string, expectedVersion = row.version) {
  const { count } = await tx.resource.updateMany({
    where: { id: row.id, version: expectedVersion, deletedAt: null },
    data: {
      kind: classify(types),
      types,
      props: props as Prisma.InputJsonValue,
      ...derivedColumns(props),
      updatedBy: userId,
      version: { increment: 1 },
    },
  });
  if (count === 0) throw new VersionConflictError(row.version);
  await tx.resourceRevision.create({
    data: { resourceId: row.id, version: row.version, types: row.types, props: row.props as Prisma.InputJsonValue, userId },
  });
}

async function softDeleteRow(tx: Tx, row: ShapeRow, userId: string, expectedVersion = row.version) {
  const { count } = await tx.resource.updateMany({
    where: { id: row.id, version: expectedVersion, deletedAt: null },
    data: { deletedAt: new Date(), updatedBy: userId, version: { increment: 1 } },
  });
  if (count === 0) throw new VersionConflictError(row.version);
  await tx.resourceRevision.create({
    data: { resourceId: row.id, version: row.version, types: row.types, props: row.props as Prisma.InputJsonValue, deleted: true, userId },
  });
}

type CreateOptions = {
  /** Unmanaged triples to carry over (duplicate / import). Index-aligned with input.properties. */
  baseNodeProps?: Props;
  basePropertyProps?: Props[];
};

async function createInTx(tx: Tx, projectId: string, input: ProfileInput, userId: string, opts: CreateOptions = {}) {
  await resolvePaths(tx, projectId, input.properties, userId);
  const id = uuidv4();
  const nodeUri = profileIri(projectId, id);
  const propertyUris: string[] = [];
  for (const [i, p] of input.properties.entries()) {
    const pid = uuidv4();
    const pUri = `${nodeUri}/properties/${pid}`;
    propertyUris.push(pUri);
    // Blank-node objects of copied rows (e.g. a foreign sh:in list) are replaced by a fresh list.
    const base = Object.fromEntries(
      Object.entries(opts.basePropertyProps?.[i] ?? {}).filter(([k, v]) => k !== SH_IN || v.every((t) => t.type !== 'bnode'))
    );
    const inTerm = p.in?.length ? await writeList(tx, projectId, p.in, userId) : p.in !== undefined ? null : undefined;
    await insertRow(tx, projectId, pid, pUri, [PROPERTY_SHAPE], propertyShapeProps(base, p, inTerm), userId);
  }
  await insertRow(tx, projectId, id, nodeUri, [NODE_SHAPE], nodeShapeProps(opts.baseNodeProps ?? {}, input, propertyUris), userId);
  return id;
}

export async function createProfile(projectId: string, input: ProfileInput, userId: string, opts: CreateOptions = {}) {
  await ensureProject(projectId);
  return prisma.$transaction((tx) => createInTx(tx, projectId, input, userId, opts), TX_OPTIONS);
}

async function loadShapeRows(tx: Tx, projectId: string, uris: string[]): Promise<ShapeRow[]> {
  if (!uris.length) return [];
  const rows = await tx.resource.findMany({
    where: { projectId, uri: { in: uris }, deletedAt: null },
    select: { id: true, uri: true, props: true, version: true, types: true, updatedAt: true, createdAt: true },
  });
  return rows.map((r) => ({ ...r, props: r.props as Props }));
}

/** Property-shape IRIs that some other live NodeShape also references (never edited in place). */
async function sharedPropertyUris(tx: Tx, projectId: string, exceptId: string): Promise<Set<string>> {
  const others = (await liveNodeShapes(projectId, tx)).filter((s) => s.id !== exceptId);
  return new Set(others.flatMap((s) => propertyUrisOf(s.props)));
}

export type ProfileWriteStats = { created: number; updated: number; deleted: number; unchanged: number };

/**
 * Replace a profile with `input` if the NodeShape is still at `expectedVersion`.
 * Property rows are matched by `uri`, then by `path`; unmatched old rows are
 * soft-deleted. Triples the editor does not manage (e.g. sh:in) are kept.
 * The NodeShape version is always bumped so it guards the whole profile.
 */
export async function updateProfile(
  projectId: string,
  id: string,
  expectedVersion: number,
  input: ProfileInput,
  userId: string
): Promise<ProfileWriteStats> {
  return prisma.$transaction(async (tx) => {
    const node = (await liveNodeShapes(projectId, tx)).find((s) => s.id === id);
    if (!node) throw new NotFoundError();
    if (node.version !== expectedVersion) throw new VersionConflictError(node.version);
    await resolvePaths(tx, projectId, input.properties, userId);

    const shared = await sharedPropertyUris(tx, projectId, id);
    const existing = (await loadShapeRows(tx, projectId, propertyUrisOf(node.props))).filter((r) => !shared.has(r.uri));
    const lists = await loadListNodes(tx, projectId, listHeadsOf(existing.map((r) => r.props)));
    const unmatched = new Map(existing.map((r) => [r.uri, r]));
    const stats: ProfileWriteStats = { created: 0, updated: 0, deleted: 0, unchanged: 0 };
    const propertyUris: string[] = [];

    const matches = input.properties.map((p) => {
      const byUri = p.uri ? unmatched.get(p.uri) : undefined;
      if (byUri) unmatched.delete(byUri.uri);
      return byUri;
    });
    for (const [i, p] of input.properties.entries()) {
      if (matches[i]) continue;
      const byPath = [...unmatched.values()].find((r) => normalizeProvUri(firstValue(r.props, `${SH}path`) ?? '') === p.path);
      if (byPath) {
        unmatched.delete(byPath.uri);
        matches[i] = byPath;
      }
    }

    for (const [i, p] of input.properties.entries()) {
      const row = matches[i];
      if (row) {
        const head = row.props[SH_IN]?.[0];
        const stored = readList(head, (b) => lists.get(b));
        let inTerm: RdfTerm | null | undefined;
        if (p.in !== undefined && !sameList(stored, p.in)) {
          inTerm = p.in?.length ? await writeList(tx, projectId, p.in, userId) : null;
          await dropList(tx, projectId, head, lists, row.uri);
        }
        const props = propertyShapeProps(row.props, p, inTerm);
        const types = row.types.includes(PROPERTY_SHAPE) ? row.types : [...row.types, PROPERTY_SHAPE];
        if (sameProps(row.props, props) && types.length === row.types.length) stats.unchanged++;
        else {
          await updateRow(tx, row, types, props, userId);
          stats.updated++;
        }
        propertyUris.push(row.uri);
      } else {
        const pid = uuidv4();
        const pUri = `${profileIri(projectId, id)}/properties/${pid}`;
        // Copy-on-write when the row was shared with another profile.
        const copied = p.uri && shared.has(p.uri) ? (await loadShapeRows(tx, projectId, [p.uri]))[0]?.props ?? {} : {};
        const base = Object.fromEntries(Object.entries(copied).filter(([k]) => k !== SH_IN));
        const inTerm = p.in?.length ? await writeList(tx, projectId, p.in, userId) : null;
        await insertRow(tx, projectId, pid, pUri, [PROPERTY_SHAPE], propertyShapeProps(base, p, inTerm), userId);
        propertyUris.push(pUri);
        stats.created++;
      }
    }
    for (const row of unmatched.values()) {
      await softDeleteRow(tx, row, userId);
      stats.deleted++;
    }

    await updateRow(tx, node, node.types, nodeShapeProps(node.props, input, propertyUris), userId, expectedVersion);
    return stats;
  }, TX_OPTIONS);
}

/** Soft-delete the NodeShape and the property shapes no other profile references. */
export async function deleteProfile(projectId: string, id: string, expectedVersion: number | undefined, userId: string) {
  await prisma.$transaction(async (tx) => {
    const node = (await liveNodeShapes(projectId, tx)).find((s) => s.id === id);
    if (!node) throw new NotFoundError();
    if (expectedVersion !== undefined && node.version !== expectedVersion) throw new VersionConflictError(node.version);
    const shared = await sharedPropertyUris(tx, projectId, id);
    for (const row of await loadShapeRows(tx, projectId, propertyUrisOf(node.props))) {
      if (!shared.has(row.uri) && row.id !== node.id) await softDeleteRow(tx, row, userId);
    }
    await softDeleteRow(tx, node, userId, node.version);
  }, TX_OPTIONS);
}

export function detailToInput(d: Pick<ProfileDetail, 'label' | 'targetClass' | 'description' | 'properties'>): ProfileInput {
  return {
    label: d.label,
    targetClass: d.targetClass || null,
    description: d.description ?? null,
    properties: d.properties.map((p, i) => ({ ...p, in: (p as EditablePropertyShape).in ?? null, order: i })),
  };
}

/** Copy a profile to new IRIs (unmanaged triples are copied too). */
export async function duplicateProfile(
  projectId: string,
  id: string,
  userId: string,
  overrides: { label?: string | null; targetClass?: string | null } = {}
): Promise<string> {
  const detail = await getProfileDetail(projectId, id);
  if (!detail) throw new NotFoundError();
  const rows = await prisma.resource.findMany({
    where: { projectId, uri: { in: [detail.uri, ...detail.properties.map((p) => p.uri)] }, deletedAt: null },
    select: { uri: true, props: true },
  });
  const propsByUri = new Map(rows.map((r) => [r.uri, r.props as Props]));
  const input = detailToInput(detail);
  input.label = overrides.label?.trim() || `${detail.label || '入力項目の設定'}（コピー）`;
  if (overrides.targetClass !== undefined) input.targetClass = overrides.targetClass || null;
  return createProfile(projectId, input, userId, {
    baseNodeProps: propsByUri.get(detail.uri),
    basePropertyProps: detail.properties.map((p) => propsByUri.get(p.uri) ?? {}),
  });
}

// ---------------------------------------------------------------------------
// Turtle import
// ---------------------------------------------------------------------------

export type ImportedProfile = {
  sourceUri: string;
  label: string;
  targetClass: string | null;
  propertyCount: number;
  id?: string;
  errors?: InputError[];
};

/** Drop triples whose object is a blank node: those subjects are not copied. */
const withoutBnodeObjects = (props: Props): Props =>
  Object.fromEntries(Object.entries(props).map(([p, v]) => [p, v.filter((t) => t.type !== 'bnode')]).filter(([, v]) => v.length));

/**
 * Create one new profile per sh:NodeShape in `turtle`, with freshly minted
 * IRIs (the source IRIs are not reused, so importing twice makes copies).
 */
export async function importProfilesFromTurtle(
  projectId: string,
  turtle: string,
  userId: string,
  opts: { dryRun?: boolean } = {}
): Promise<ImportedProfile[]> {
  const subjects = parseTurtle(turtle);
  const byUri = new Map(subjects.map((s) => [s.uri, s]));
  const results: ImportedProfile[] = [];
  for (const s of subjects.filter((x) => x.types.includes(NODE_SHAPE))) {
    const shapeUris = propertyUrisOf(s.props);
    const shapes = shapeUris
      .map((u) => (byUri.has(u) ? toPropertyShape(u, byUri.get(u)!.props, (b) => byUri.get(b)?.props) : null))
      .filter((p): p is PropertyShape => p !== null)
      .sort(sortShapes);
    const label = firstValue(s.props, RDFS_LABEL) ?? localName(s.uri);
    const parsed = parseProfileInput(
      {
        label,
        targetClass: uriValues(s.props, `${SH}targetClass`)[0] ?? null,
        description: descriptionOf(s.props),
        properties: shapes.map((p, i) => ({ ...p, uri: null, order: i })),
      },
      { requireTargetClass: false }
    );
    const entry: ImportedProfile = { sourceUri: s.uri, label, targetClass: null, propertyCount: shapes.length };
    if (!parsed.ok) {
      results.push({ ...entry, errors: parsed.errors });
      continue;
    }
    entry.targetClass = parsed.value.targetClass;
    // order = index, so parseProfileInput keeps the array order and basePropertyProps stays aligned.
    if (!opts.dryRun) {
      entry.id = await createProfile(projectId, parsed.value, userId, {
        baseNodeProps: withoutBnodeObjects(s.props),
        basePropertyProps: shapes.map((p) => withoutBnodeObjects(byUri.get(p.uri)!.props)),
      });
    }
    results.push(entry);
  }
  return results;
}

// ---------------------------------------------------------------------------
// 標準の入力項目
// ---------------------------------------------------------------------------

export type InstallStandardResult = {
  created: Array<{ id: string; label: string; targetClass: string }>;
  skipped: Array<{ targetClass: string; label: string; profileId: string; reason: 'has-profile' }>;
};

/**
 * Create the standard profiles (src/lib/profiles/standard/profiles.ts) for every
 * class that has no live profile yet. Idempotent: running it again creates nothing.
 */
export async function installStandardProfiles(
  projectId: string,
  userId: string,
  opts: { locale?: Locale; dryRun?: boolean; only?: string[] } = {}
): Promise<InstallStandardResult> {
  const locale = opts.locale ?? 'ja';
  const shapes = await liveNodeShapes(projectId);
  const active = activeByClass(shapes);
  const result: InstallStandardResult = { created: [], skipped: [] };
  for (const sp of STANDARD_PROFILES) {
    if (opts.only?.length && !opts.only.includes(sp.id) && !opts.only.includes(sp.targetClass)) continue;
    const body = standardProfileInput(sp, locale);
    const existing = active.get(sp.targetClass);
    if (existing) {
      result.skipped.push({ targetClass: sp.targetClass, label: body.label, profileId: existing, reason: 'has-profile' });
      continue;
    }
    const parsed = parseProfileInput(body, { requireTargetClass: true });
    if (!parsed.ok) throw new Error(`standard profile ${sp.id}: ${parsed.errors[0].message}`);
    const id = opts.dryRun ? '' : await createProfile(projectId, parsed.value, userId);
    result.created.push({ id, label: body.label, targetClass: sp.targetClass });
  }
  return result;
}
