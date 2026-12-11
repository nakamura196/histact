/**
 * The built-in ontology knowledge of HistAct: HisRePO.ttl + proposals + the
 * HistAct overlay, compiled into ./generated.ts by `npm run ontology:build`.
 *
 * Everything the app knows about classes and properties without looking at a
 * project (screen names, kinds, trees, date properties) is derived here.
 * Project-declared rdfs:Class / rdf:Property rows are merged on top at runtime
 * (src/lib/store/classes.ts, src/lib/store/queries.ts, src/lib/store/classify.ts).
 *
 * How to change it: docs/ontology/README.md. Client-safe: no server imports.
 */
import { ONTOLOGY_CLASSES, ONTOLOGY_PROPERTIES, ONTOLOGY_SOURCES, TERM } from './generated';
import type { OntologyClass, OntologyKind, OntologyProperty, SuggestedShape } from './types';

export { ONTOLOGY_CLASSES, ONTOLOGY_PROPERTIES, ONTOLOGY_SOURCES, TERM };
export type * from './types';

export const ONTOLOGY_KINDS: OntologyKind[] = ['activity', 'entity', 'agent'];

/** Root class of each record kind. */
export const KIND_ROOT_CLASS: Record<OntologyKind, string> = {
  activity: TERM.prov.Activity,
  entity: TERM.prov.Entity,
  agent: TERM.prov.Agent,
};

export const CLASS_BY_IRI: ReadonlyMap<string, OntologyClass> = new Map(ONTOLOGY_CLASSES.map((c) => [c.iri, c]));
export const PROPERTY_BY_IRI: ReadonlyMap<string, OntologyProperty> = new Map(ONTOLOGY_PROPERTIES.map((p) => [p.iri, p]));

/** Classes of one kind (by rdfs:subClassOf / histact:treeParent), in overlay order. */
export function classesOfKind(kind: OntologyKind): string[] {
  return ONTOLOGY_CLASSES.filter((c) => c.kind === kind).map((c) => c.iri);
}

/** Classes of an entity group (histact:entityGroup): places and holding institutions, attached files. */
export function classesOfEntityGroup(group: 'place' | 'file'): string[] {
  return ONTOLOGY_CLASSES.filter((c) => c.entityGroup === group).map((c) => c.iri);
}

/** Parent of a class in HistAct's tree of its kind: histact:treeParent, else the first rdfs:subClassOf of the same kind, else the root. */
export function treeParentOf(c: OntologyClass): string | null {
  if (!c.kind) return null;
  const root = KIND_ROOT_CLASS[c.kind];
  if (c.iri === root) return null;
  return c.treeParent ?? c.parents.find((p) => CLASS_BY_IRI.get(p)?.kind === c.kind) ?? root;
}

const byOrder = (a: number | undefined, b: number | undefined) => (a ?? Infinity) - (b ?? Infinity);

/** Classes offered in every project (histact:offerAsKind): kind chooser, class list, 「新しく登録」. */
export function offeredClasses(kind: OntologyKind): Array<{ uri: string; parent: string | null; comment: string | null }> {
  return ONTOLOGY_CLASSES.filter((c) => c.kind === kind && c.offerAsKind).map((c) => ({
    uri: c.iri,
    parent: treeParentOf(c),
    comment: c.comment?.ja ?? null,
  }));
}

/** Classes shown in 種類別の一覧 even without records (histact:browseOrder), in that order. */
export function browseTreeClasses(kind: OntologyKind): Array<{ uri: string; parent: string | null }> {
  return ONTOLOGY_CLASSES.filter((c) => c.kind === kind && c.browseOrder !== undefined)
    .slice()
    .sort((a, b) => byOrder(a.browseOrder, b.browseOrder))
    .map((c) => ({ uri: c.iri, parent: treeParentOf(c) }));
}

/** Kind chooser card groups (histact:chooserGroup), ordered by histact:chooserOrder. */
export function chooserGroups(): Record<OntologyKind, Array<{ key: string; classes: string[] }>> {
  const out: Record<OntologyKind, Array<{ key: string; classes: string[] }>> = { activity: [], entity: [], agent: [] };
  const members = ONTOLOGY_CLASSES.filter((c) => c.chooser).slice().sort((a, b) => a.chooser!.order - b.chooser!.order);
  const groups = new Map<string, { kind: OntologyKind | null; classes: string[] }>();
  for (const c of members) {
    const g = groups.get(c.chooser!.group) ?? { kind: null, classes: [] };
    g.kind ??= c.kind;
    g.classes.push(c.iri);
    groups.set(c.chooser!.group, g);
  }
  for (const [key, g] of groups) if (g.kind) out[g.kind].push({ key, classes: g.classes });
  return out;
}

/** Predicates offered in the form settings editor (histact:predicateListOrder). */
export function listedPredicates(): Array<{ uri: string; label: string | null; suggested: SuggestedShape }> {
  return ONTOLOGY_PROPERTIES.filter((p) => p.predicateList)
    .slice()
    .sort((a, b) => a.predicateList!.order - b.predicateList!.order)
    .map((p) => ({ uri: p.iri, label: p.label?.ja ?? null, suggested: p.predicateList!.suggested }));
}

/** Date properties (histact:isDate), with the property that keeps their written text. */
export const DATE_PROPERTIES: ReadonlyArray<{ uri: string; textProperty: string | null }> = ONTOLOGY_PROPERTIES.filter((p) => p.isDate).map((p) => ({
  uri: p.iri,
  textProperty: p.dateTextProperty ?? null,
}));
