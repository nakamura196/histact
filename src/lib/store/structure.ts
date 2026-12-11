/**
 * "Research structure" of a project (GET /api/projects/{id}/structure): which record is a question, a finding,
 * a description, a relation between findings, data or a cited work, and how they rest on each other.
 *
 * Everything is derived from the roles the data already carries (rdf:type, prov:wasGeneratedBy / prov:generated,
 * hisrepo:source / target / satisfies / citing, schema:additionalType = ColligationType). One query, no per-record
 * lookups; the roles are decided here so that the pages (and API users) do not repeat the ontology logic.
 */
import { prisma } from '@/lib/db';
import { NS, localName } from '@/lib/rdf/terms';
import { CLASS_BY_IRI, ONTOLOGY_CLASSES } from '@/lib/ontology';
import { entityGroup } from '@/lib/store/classify';

const H = NS.hisrepo;
const P = NS.prov;
const TYPES = {
  question: `${H}Question`,
  finding: `${H}HistoricalKnowledge`,
  description: `${H}HistoricalDescription`,
  relation: `${H}Colligation`,
  secondary: `${H}SecondarySource`,
  primary: `${H}PrimarySource`,
  source: `${H}Source`,
  data: `${H}Data`,
  dataset: `${NS.schema}Dataset`,
  figure: `${NS.schema}ImageObject`,
  script: `${NS.schema}SoftwareSourceCode`,
  publication: `${H}Publication`,
};
const PRED = {
  generatedBy: `${P}wasGeneratedBy`,
  generated: `${P}generated`,
  derivedFrom: `${P}wasDerivedFrom`,
  source: `${H}source`,
  target: `${H}target`,
  satisfies: `${H}satisfies`,
  citing: `${H}citing`,
  kindOfRelation: `${NS.schema}additionalType`,
};

export type StructureRole = 'question' | 'finding' | 'description' | 'relation' | 'data' | 'figure' | 'script' | 'source' | 'cited' | 'other';

export type StructureItem = { id: string; label: string; type: string; role: StructureRole };
export type StructureActivity = { id: string; label: string; type: string; outputs: StructureItem[] };
export type StructureStage = {
  /** Class IRI of the stage (hisrepo:Problematizing …), or "other" for activities of no HisRePO class. */
  key: string;
  activities: StructureActivity[];
  /** Works cited by this stage's activities (hisrepo:citing). A work cited in two stages appears in both. */
  cited: Array<{ id: string; label: string }>;
};
export type StructureRelation = {
  id: string;
  label: string;
  /** ColligationType IRI (hisrepo:Hence …) or null. */
  kindOfRelation: string | null;
  sourceId: string | null;
  targetId: string | null;
};
export type StructureResult = {
  projectId: string;
  counts: {
    activities: number;
    questions: number;
    findings: number;
    descriptions: number;
    relations: number;
    data: number;
    figures: number;
    citedWorks: number;
  };
  stages: StructureStage[];
  /** Records no activity produced and that are not cited works (e.g. the collective primary source). */
  unplaced: StructureItem[];
  /** Cited works that no activity cites. */
  citedUnplaced: Array<{ id: string; label: string }>;
  questions: Array<{ id: string; label: string; descriptionIds: string[] }>;
  descriptions: Array<{ id: string; label: string; questionIds: string[]; derivedFromIds: string[] }>;
  findings: Array<{ id: string; label: string }>;
  relations: StructureRelation[];
  /**
   * Descriptions that answer no question and lead to no description that does
   * (following relations whose source is the description and the "derived from" links).
   */
  unansweredDescriptionIds: string[];
  /** Findings that are the source of no relation and that no description derives from. */
  unusedFindingIds: string[];
};

type Row = {
  id: string;
  uri: string;
  kind: 'activity' | 'entity';
  types: string[];
  label: string | null;
  p: Record<string, Array<{ type: string; value: string }>> | null;
};

const PROP_KEYS = Object.values(PRED);

/** Stage order = histact:browseOrder of the HisRePO activity classes (Problematizing, Collecting, Interpreting, …). */
const STAGE_CLASSES: string[] = ONTOLOGY_CLASSES.filter((c) => c.kind === 'activity' && c.iri.startsWith(H) && c.browseOrder !== undefined)
  .sort((a, b) => (a.browseOrder ?? 0) - (b.browseOrder ?? 0))
  .map((c) => c.iri);

/** Most specific stage class of an activity: its own type, else the nearest ancestor that is a stage class. */
function stageOf(types: string[]): string {
  for (const t of types) {
    const seen = new Set<string>();
    let cur: string | undefined = t;
    while (cur && !seen.has(cur)) {
      if (STAGE_CLASSES.includes(cur)) return cur;
      seen.add(cur);
      cur = CLASS_BY_IRI.get(cur)?.parents[0];
    }
  }
  return 'other';
}

function roleOf(types: string[], generated: boolean): StructureRole {
  const has = (t: string) => types.includes(t);
  if (has(TYPES.question)) return 'question';
  if (has(TYPES.finding)) return 'finding';
  if (has(TYPES.description)) return 'description';
  if (has(TYPES.relation)) return 'relation';
  if (has(TYPES.figure)) return 'figure';
  if (has(TYPES.script)) return 'script';
  if (has(TYPES.dataset) || has(TYPES.data)) return 'data';
  // A work nobody in the project produced (no prov:wasGeneratedBy / prov:generated) is a cited / prior work.
  if (!generated && (has(TYPES.secondary) || has(TYPES.source) || has(TYPES.publication))) return 'cited';
  return 'other';
}

/** The class shown as the badge: the first type the ontology knows, else the first type. */
const primaryType = (types: string[]) => types.find((t) => CLASS_BY_IRI.has(t)) ?? types[0] ?? '';

export async function getStructure(projectId: string): Promise<StructureResult> {
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT id::text AS id, uri, kind::text AS kind, types, label,
      (SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(props) e WHERE e.key = ANY(${PROP_KEYS}::text[])) AS p
    FROM resources
    WHERE project_id = ${projectId} AND deleted_at IS NULL AND kind IN ('activity', 'entity')
    ORDER BY created_at, uri`;

  const byUri = new Map(rows.map((r) => [r.uri, r]));
  const labelOf = (r: Row) => r.label?.trim() || localName(r.uri);
  const uris = (r: Row, pred: string) => (r.p?.[pred] ?? []).filter((t) => t.type === 'uri').map((t) => t.value);
  const idsOf = (r: Row, pred: string) => uris(r, pred).map((u) => byUri.get(u)?.id).filter((x): x is string => !!x);

  const activities = rows.filter((r) => r.kind === 'activity');
  const entities = rows.filter((r) => r.kind === 'entity' && entityGroup(r.types) === 'source');

  // Entity uri -> activity that produced it (either direction of the PROV link).
  const producer = new Map<string, Row>();
  for (const a of activities) for (const u of uris(a, PRED.generated)) if (!producer.has(u)) producer.set(u, a);
  for (const e of entities) {
    for (const u of uris(e, PRED.generatedBy)) {
      const a = byUri.get(u);
      if (a?.kind === 'activity' && !producer.has(e.uri)) producer.set(e.uri, a);
    }
  }

  const items = new Map<string, StructureItem>();
  for (const e of entities) {
    items.set(e.uri, { id: e.id, label: labelOf(e), type: primaryType(e.types), role: roleOf(e.types, producer.has(e.uri)) });
  }

  // Stages.
  const stageMap = new Map<string, StructureStage>();
  const stageFor = (key: string) => {
    let s = stageMap.get(key);
    if (!s) stageMap.set(key, (s = { key, activities: [], cited: [] }));
    return s;
  };
  const placed = new Set<string>();
  const citedPlaced = new Set<string>();
  for (const a of activities) {
    const stage = stageFor(stageOf(a.types));
    const outputs: StructureItem[] = [];
    for (const e of entities) if (producer.get(e.uri) === a) {
      const it = items.get(e.uri)!;
      outputs.push(it);
      placed.add(e.uri);
    }
    stage.activities.push({ id: a.id, label: labelOf(a), type: primaryType(a.types), outputs: outputs.filter((o) => o.role !== 'cited') });
    const seen = new Set(stage.cited.map((c) => c.id));
    for (const u of uris(a, PRED.citing)) {
      const w = items.get(u);
      if (w && !seen.has(w.id)) {
        seen.add(w.id);
        stage.cited.push({ id: w.id, label: w.label });
      }
      citedPlaced.add(u);
    }
  }
  const stages = [...STAGE_CLASSES, 'other'].map((k) => stageMap.get(k)).filter((s): s is StructureStage => !!s);

  const unplaced = [...items.entries()].filter(([u, it]) => !placed.has(u) && it.role !== 'cited').map(([, it]) => it);
  const citedUnplaced = [...items.entries()].filter(([u, it]) => it.role === 'cited' && !citedPlaced.has(u)).map(([, it]) => ({ id: it.id, label: it.label }));

  // Argument.
  const withRole = (role: StructureRole) => entities.filter((e) => items.get(e.uri)!.role === role);
  const questionRows = withRole('question');
  const descRows = withRole('description');
  const findingRows = withRole('finding');
  const relationRows = withRole('relation');

  const relations: StructureRelation[] = relationRows.map((r) => ({
    id: r.id,
    label: labelOf(r),
    kindOfRelation: uris(r, PRED.kindOfRelation)[0] ?? null,
    sourceId: idsOf(r, PRED.source)[0] ?? null,
    targetId: idsOf(r, PRED.target)[0] ?? null,
  }));

  const descriptions = descRows.map((d) => ({
    id: d.id,
    label: labelOf(d),
    questionIds: idsOf(d, PRED.satisfies).filter((id) => questionRows.some((q) => q.id === id)),
    derivedFromIds: idsOf(d, PRED.derivedFrom),
  }));
  const questions = questionRows.map((q) => ({
    id: q.id,
    label: labelOf(q),
    descriptionIds: descriptions.filter((d) => d.questionIds.includes(q.id)).map((d) => d.id),
  }));

  // A description "leads to" an answering one if a relation or a derivation points from it to a description that does.
  const answering = new Set(descriptions.filter((d) => d.questionIds.length > 0).map((d) => d.id));
  const leadsOn = new Map<string, string[]>();
  const link = (from: string, to: string) => leadsOn.set(from, [...(leadsOn.get(from) ?? []), to]);
  for (const r of relations) if (r.sourceId && r.targetId) link(r.sourceId, r.targetId);
  for (const d of descriptions) for (const f of d.derivedFromIds) link(f, d.id);
  const reaches = (id: string, seen = new Set<string>()): boolean => {
    if (answering.has(id)) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return (leadsOn.get(id) ?? []).some((n) => reaches(n, seen));
  };
  const unansweredDescriptionIds = descriptions.filter((d) => !reaches(d.id)).map((d) => d.id);

  const used = new Set<string>([...relations.map((r) => r.sourceId ?? ''), ...descriptions.flatMap((d) => d.derivedFromIds)]);
  const findings = findingRows.map((f) => ({ id: f.id, label: labelOf(f) }));
  const unusedFindingIds = findings.filter((f) => !used.has(f.id)).map((f) => f.id);

  const count = (role: StructureRole) => [...items.values()].filter((i) => i.role === role).length;
  return {
    projectId,
    counts: {
      activities: activities.length,
      questions: questions.length,
      findings: findings.length,
      descriptions: descriptions.length,
      relations: relations.length,
      data: count('data'),
      figures: count('figure'),
      citedWorks: count('cited'),
    },
    stages,
    unplaced,
    citedUnplaced,
    questions,
    descriptions,
    findings,
    relations,
    unansweredDescriptionIds,
    unusedFindingIds,
  };
}
