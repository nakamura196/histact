/**
 * What a link field (場所・所蔵機関, 関わった人, 使った史料 …) may point to:
 * which records are suggested, and which kinds can be registered on the spot.
 *
 * sh:class wins (including its subclasses). Without it, the predicate's meaning
 * decides: prov:atLocation → places and organizations, prov:wasAssociatedWith →
 * people and organizations, prov:used → sources and outputs. The kinds offered
 * in 「新しく登録」 follow the meaning too (CREATE_BY_PREDICATE), within sh:class.
 */
import { NS } from '@/lib/rdf/terms';
import { classesOfEntityGroup, classesOfKind } from '@/lib/ontology';
import type { ClassTreeNode } from '../lib/api';
import type { ApiResource } from '../lib/types';
import type { FieldDef } from '../lib/fields';
import type { EditableKind } from '../lib/types';

const p = NS.prov;
const s = NS.schema;
const h = NS.hisrepo;

export type CreateOption = { classIri: string; kind: EditableKind };

export type LinkTargets = {
  /** Allowed rdf:type values (null = any). */
  classes: Set<string> | null;
  /** Allowed resource kinds (null = any editable kind). */
  kinds: EditableKind[] | null;
  /** sh:class of the field itself (not its subclasses), when given. */
  explicit?: Set<string>;
  /** Kinds offered in 「新しく登録」, first = preselected. Empty = no inline registration. */
  create: CreateOption[];
};

/**
 * Attached files (histact:entityGroup "file": the schema:MediaObject HistAct makes for an RDM file).
 * They are not offered in link fields unless the field asks for them by sh:class: a file named
 * like a dataset record (inscriptions.csv) was picked instead of the dataset, breaking the
 * provenance chain (docs/usability/2026-09-persona-c.md C-01). 「すべて表示」 still shows them.
 */
const FILE_CLASSES = new Set(classesOfEntityGroup('file'));

/** Places and holding institutions (histact:entityGroup "place" in the ontology overlay), plus organizations. */
const PLACE_CLASSES = [...classesOfEntityGroup('place'), `${p}Organization`, `${s}Organization`, `${NS.foaf}Organization`];
const AGENT_KIND_CLASSES = new Set(classesOfKind('agent'));

const PLACE_PREDICATES = new Set([`${p}atLocation`, `${s}holdingArchive`, `${s}location`, `${s}contentLocation`, `${s}locationCreated`]);
const AGENT_PREDICATES = new Set([`${p}wasAssociatedWith`, `${p}wasAttributedTo`, `${p}actedOnBehalfOf`, `${NS.dcterms}creator`, `${NS.dcterms}contributor`, `${s}author`, `${s}creator`, `${s}contributor`]);
const SOURCE_PREDICATES = new Set([`${p}used`, `${p}generated`, `${p}wasDerivedFrom`, `${p}hadMember`, `${h}respecting`, `${NS.dc}source`, `${NS.dcterms}source`]);
const ACTIVITY_PREDICATES = new Set([`${p}wasGeneratedBy`, `${p}wasInformedBy`, `${p}wasInvalidatedBy`]);

/**
 * Kinds offered in 「新しく登録」 by the meaning of the field, most likely first.
 * できた成果 (prov:generated) → findings and outputs; 使った史料 (prov:used) → sources and data.
 */
const OUTPUT_KINDS = [`${h}HistoricalKnowledge`, `${h}Data`, `${h}Publication`, `${h}HistoricalDescription`, `${h}Question`, `${s}ImageObject`, `${s}Dataset`];
const INPUT_KINDS = [`${h}PrimarySource`, `${h}SecondarySource`, `${h}Data`];
/** Digital history: datasets and scripts are used like sources (docs/design/architecture.md §4). */
const USED_KINDS = [...INPUT_KINDS, `${s}Dataset`, `${s}SoftwareSourceCode`, `${s}ImageObject`];
const CREATE_BY_PREDICATE: Record<string, string[]> = {
  [`${p}generated`]: OUTPUT_KINDS,
  [`${p}used`]: USED_KINDS,
  [`${p}wasAssociatedWith`]: [`${p}Person`, `${p}Organization`, `${p}SoftwareAgent`],
  [`${p}wasDerivedFrom`]: [...INPUT_KINDS, `${h}HistoricalKnowledge`],
  [`${NS.dc}source`]: INPUT_KINDS,
  [`${NS.dcterms}source`]: INPUT_KINDS,
};
/** Roots that only say 「種類を決めない」: offered after the specific kinds, not preselected. */
const GENERIC_CLASSES = new Set([`${p}Entity`, `${p}Agent`, `${p}Activity`]);
const MAX_CREATE = 6;

/** The class and every class below it in the project's class tree. */
export function subclassClosure(roots: string[], tree: ClassTreeNode[]): Set<string> {
  const children = new Map<string, string[]>();
  for (const node of tree) {
    for (const parent of new Set([...node.parents, ...node.superClasses])) {
      children.set(parent, [...(children.get(parent) ?? []), node.uri]);
    }
  }
  const out = new Set<string>();
  const stack = [...roots];
  while (stack.length) {
    const c = stack.pop()!;
    if (out.has(c)) continue;
    out.add(c);
    stack.push(...(children.get(c) ?? []));
  }
  return out;
}

/** Kind a new record of this class belongs to. */
export function kindOfClass(classIri: string, tree: ClassTreeNode[]): EditableKind {
  const node = tree.find((n) => n.uri === classIri);
  if (node) return node.kind;
  return AGENT_KIND_CLASSES.has(classIri) ? 'agent' : 'entity';
}

export function linkTargets(field: Pick<FieldDef, 'path' | 'class'>, tree: ClassTreeNode[]): LinkTargets {
  if (field.class) {
    const classes = subclassClosure([field.class], tree);
    // Without the class tree (not loaded) only the plain prov:Entity root is known to cover the built-in kinds.
    const allowed = (c: string) => classes.has(c) || (tree.length === 0 && field.class === `${p}Entity`);
    const preferred = (CREATE_BY_PREDICATE[field.path] ?? []).filter(allowed);
    const rest = [...classes].filter((c) => c !== field.class && !preferred.includes(c) && !GENERIC_CLASSES.has(c));
    const ordered = GENERIC_CLASSES.has(field.class) && preferred.length ? [...preferred, field.class] : [field.class, ...preferred, ...rest];
    const create = [...new Set(ordered)].slice(0, Math.max(MAX_CREATE, preferred.length + 1)).map((classIri) => ({ classIri, kind: kindOfClass(classIri, tree) }));
    return { classes, kinds: null, create, explicit: new Set([field.class]) };
  }
  if (PLACE_PREDICATES.has(field.path)) {
    return {
      classes: subclassClosure(PLACE_CLASSES, tree),
      kinds: null,
      create: [
        { classIri: `${p}Location`, kind: 'entity' },
        { classIri: `${p}Organization`, kind: 'agent' },
      ],
    };
  }
  if (AGENT_PREDICATES.has(field.path)) {
    return {
      classes: null,
      kinds: ['agent'],
      create: (CREATE_BY_PREDICATE[field.path] ?? [`${p}Person`, `${p}Organization`]).map((classIri) => ({ classIri, kind: 'agent' as const })),
    };
  }
  if (SOURCE_PREDICATES.has(field.path)) {
    return {
      classes: null,
      kinds: ['entity'],
      create: [...(CREATE_BY_PREDICATE[field.path] ?? [`${h}PrimarySource`, `${h}SecondarySource`]), `${p}Entity`].map((classIri) => ({ classIri, kind: 'entity' as const })),
    };
  }
  if (ACTIVITY_PREDICATES.has(field.path)) return { classes: null, kinds: ['activity'], create: [] };
  return { classes: null, kinds: null, create: [] };
}

export function matchesTargets(r: Pick<ApiResource, 'kind' | 'types'>, targets: LinkTargets): boolean {
  if (r.types.length && r.types.every((t) => FILE_CLASSES.has(t)) && ![...FILE_CLASSES].some((c) => targets.explicit?.has(c))) return false;
  if (targets.classes && !r.types.some((t) => targets.classes!.has(t))) return false;
  if (targets.kinds && !targets.kinds.includes(r.kind as EditableKind)) return false;
  return true;
}
