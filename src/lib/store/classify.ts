import type { ResourceKind } from '@prisma/client';
import { NS, firstValue, type Props } from '@/lib/rdf/terms';
import { classesOfEntityGroup, classesOfKind } from '@/lib/ontology';

/**
 * Built-in activity / agent classes: those reaching prov:Activity / prov:Agent
 * in ontology/HisRePO.ttl + the HistAct overlay (src/lib/ontology).
 */
export const ACTIVITY_CLASSES: ReadonlySet<string> = new Set(classesOfKind('activity'));

export const AGENT_CLASSES: ReadonlySet<string> = new Set(classesOfKind('agent'));

const PROFILE_CLASSES = new Set([`${NS.sh}NodeShape`, `${NS.sh}PropertyShape`]);

const SCHEMA_CLASSES = new Set([
  `${NS.rdfs}Class`, `${NS.rdf}Property`, `${NS.owl}Class`, `${NS.owl}ObjectProperty`,
  `${NS.owl}DatatypeProperty`, `${NS.owl}Ontology`, `${NS.skos}Concept`, `${NS.skos}ConceptScheme`,
  'https://next-dydra.vercel.app/vocabulary/schema#Vocabulary',
]);

/**
 * Classes declared in the project itself as (transitive) subclasses of
 * prov:Activity / prov:Agent, e.g. `hisrepo:Colligating rdfs:subClassOf hisrepo:Interpreting`.
 */
export function subclassClosure(
  schemaResources: Array<{ uri: string; props: Props }>
): { activity: Set<string>; agent: Set<string> } {
  const parents = new Map<string, string[]>();
  for (const r of schemaResources) {
    const sup = (r.props[`${NS.rdfs}subClassOf`] ?? []).map((t) => t.value);
    if (sup.length) parents.set(r.uri, sup);
  }
  const reaches = (cls: string, roots: ReadonlySet<string>, seen = new Set<string>()): boolean => {
    if (roots.has(cls)) return true;
    if (seen.has(cls)) return false;
    seen.add(cls);
    return (parents.get(cls) ?? []).some((p) => reaches(p, roots, seen));
  };
  const activity = new Set(ACTIVITY_CLASSES);
  const agent = new Set(AGENT_CLASSES);
  for (const cls of parents.keys()) {
    if (reaches(cls, ACTIVITY_CLASSES)) activity.add(cls);
    if (reaches(cls, AGENT_CLASSES)) agent.add(cls);
  }
  return { activity, agent };
}

export function classify(
  types: string[],
  closure: { activity: ReadonlySet<string>; agent: ReadonlySet<string> } = { activity: ACTIVITY_CLASSES, agent: AGENT_CLASSES }
): ResourceKind {
  if (types.some((t) => PROFILE_CLASSES.has(t))) return 'profile';
  if (types.some((t) => SCHEMA_CLASSES.has(t))) return 'schema';
  if (types.some((t) => closure.activity.has(t))) return 'activity';
  if (types.some((t) => closure.agent.has(t))) return 'agent';
  // In PROV, anything typed that is neither an activity nor an agent is an entity.
  if (types.length > 0) return 'entity';
  return 'other';
}

/** Columns kept in sync with props on every write. */
export function derivedColumns(props: Props) {
  return {
    label: firstValue(props, `${NS.rdfs}label`) ?? firstValue(props, `${NS.schema}name`),
    startedAt: firstValue(props, `${NS.prov}startedAtTime`),
    endedAt: firstValue(props, `${NS.prov}endedAtTime`),
  };
}

/** Classes of places and holding institutions (場所・所蔵機関; histact:entityGroup "place"). */
export const PLACE_CLASSES: ReadonlySet<string> = new Set(classesOfEntityGroup('place'));
/** Files attached from GakuNin RDM (添付ファイル, see src/lib/attachments/model.ts; histact:entityGroup "file"). */
export const FILE_CLASSES: ReadonlySet<string> = new Set(classesOfEntityGroup('file'));

/**
 * Which group an entity is counted and listed in. Places and attached files
 * are entities in PROV, but researchers do not think of them as 史料・成果物.
 */
export type EntityGroup = 'source' | 'place' | 'file';
export function entityGroup(types: string[]): EntityGroup {
  if (types.some((t) => FILE_CLASSES.has(t))) return 'file';
  if (types.some((t) => PLACE_CLASSES.has(t))) return 'place';
  return 'source';
}
