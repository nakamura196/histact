/**
 * Shared code of the ontology scripts: reads ontology/*.ttl and produces the
 * model written to src/lib/ontology/generated.ts.
 *
 *   ontology/HisRePO.ttl             vendored copy of HisRePOnto (npm run ontology:update)
 *   ontology/HisRePO.source.json     where and when it was taken from
 *   ontology/proposals/*.ttl         terms proposed for HisRePO
 *   ontology/histact-overlay.ttl     labels, hints, grouping and ordering used by HistAct
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { Parser, type Quad } from 'n3';
import type {
  LangText, OntologyClass, OntologyKind, OntologyProperty, OntologySources, SuggestedShape, TermSource,
} from '../../src/lib/ontology/types';

export const ROOT = path.resolve(__dirname, '../..');
export const ONTOLOGY_DIR = path.join(ROOT, 'ontology');
export const HISREPO_FILE = path.join(ONTOLOGY_DIR, 'HisRePO.ttl');
export const SOURCE_JSON = path.join(ONTOLOGY_DIR, 'HisRePO.source.json');
export const OVERLAY_FILE = path.join(ONTOLOGY_DIR, 'histact-overlay.ttl');
export const PROPOSALS_DIR = path.join(ONTOLOGY_DIR, 'proposals');
export const GENERATED_FILE = path.join(ROOT, 'src/lib/ontology/generated.ts');

export const HISREPO_BASE = 'https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl';
export const HISREPO_RAW_URL = 'https://raw.githubusercontent.com/HisRePOnto/HisRePOnto/main/HisRePO.ttl';

export const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  owl: 'http://www.w3.org/2002/07/owl#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
  skos: 'http://www.w3.org/2004/02/skos/core#',
  sh: 'http://www.w3.org/ns/shacl#',
  prov: 'http://www.w3.org/ns/prov#',
  schema: 'http://schema.org/',
  dcterms: 'http://purl.org/dc/terms/',
  dc: 'http://purl.org/dc/elements/1.1/',
  foaf: 'http://xmlns.com/foaf/0.1/',
  cito: 'http://purl.org/spar/cito/',
  hico: 'http://purl.org/emmedi/hico/',
  hisrepo: `${HISREPO_BASE}#`,
  histact: 'https://github.com/nakamura196/hisrepo_next/blob/main/ontology/histact-overlay.ttl#',
} as const;

const RDF_TYPE = `${NS.rdf}type`;
const CLASS_TYPES = new Set([`${NS.owl}Class`, `${NS.rdfs}Class`]);
const PROPERTY_TYPES = new Set([`${NS.rdf}Property`, `${NS.owl}ObjectProperty`, `${NS.owl}DatatypeProperty`, `${NS.owl}AnnotationProperty`]);
const KIND_ROOTS: Array<[OntologyKind, string]> = [
  ['activity', `${NS.prov}Activity`],
  ['agent', `${NS.prov}Agent`],
  ['entity', `${NS.prov}Entity`],
];
const DATE_AS_WRITTEN = `${NS.hisrepo}dateAsWritten`;

/** Overlay annotation properties (histact:*). Anything else in that namespace is a typo. */
const H = (n: string) => NS.histact + n;
const OVERLAY_PROPERTIES = new Set(
  ['kind', 'treeParent', 'offerAsKind', 'browseOrder', 'chooserGroup', 'chooserOrder', 'entityGroup', 'isDate',
    'predicateListOrder', 'suggestedDatatype', 'suggestedNodeKind', 'suggestedClass'].map(H)
);

export const localName = (iri: string) => iri.split(/[/#]/).pop() || iri;

export function curie(iri: string): string {
  for (const [p, ns] of Object.entries(NS)) if (iri.startsWith(ns) && iri.length > ns.length) return `${p}:${iri.slice(ns.length)}`;
  return `<${iri}>`;
}

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

export type ParsedFile = { file: string; text: string; quads: Quad[] };

export function parseTtl(file: string, text: string, baseIRI?: string): ParsedFile {
  try {
    return { file, text, quads: new Parser({ baseIRI }).parse(text) };
  } catch (e) {
    throw new Error(`${path.relative(ROOT, file)}: Turtle として読めません: ${(e as Error).message}`);
  }
}

export function readInputs(overrides: { hisrepoText?: string } = {}) {
  const hisrepo = parseTtl(HISREPO_FILE, overrides.hisrepoText ?? readFileSync(HISREPO_FILE, 'utf8'), HISREPO_BASE);
  const overlay = parseTtl(OVERLAY_FILE, readFileSync(OVERLAY_FILE, 'utf8'));
  const proposals = existsSync(PROPOSALS_DIR)
    ? readdirSync(PROPOSALS_DIR).filter((f) => f.endsWith('.ttl')).sort().map((f) => {
        const file = path.join(PROPOSALS_DIR, f);
        return parseTtl(file, readFileSync(file, 'utf8'));
      })
    : [];
  const source = existsSync(SOURCE_JSON) ? (JSON.parse(readFileSync(SOURCE_JSON, 'utf8')) as Record<string, string | null>) : {};
  return { hisrepo, overlay, proposals, source };
}

// ---------------------------------------------------------------------------
// Per-file summary (used by ontology:update for diffs)
// ---------------------------------------------------------------------------

export type TermSummary = {
  iri: string;
  category: 'class' | 'property';
  types: string[];
  parents: string[];
  domains: string[];
  ranges: string[];
  comments: string[];
  labels: string[];
  deprecated: boolean;
  replacedBy: string[];
};

const lit = (q: Quad) => (q.object.termType === 'Literal' ? `${q.object.value}${q.object.language ? `@${q.object.language}` : ''}` : q.object.value);

/** Classes and properties declared (rdf:type) in one file, in document order. */
export function summarize(parsed: ParsedFile): Map<string, TermSummary> {
  const out = new Map<string, TermSummary>();
  for (const q of parsed.quads) {
    if (q.predicate.value !== RDF_TYPE || q.subject.termType !== 'NamedNode') continue;
    const category = CLASS_TYPES.has(q.object.value) ? 'class' : PROPERTY_TYPES.has(q.object.value) ? 'property' : null;
    if (!category || q.subject.value.startsWith(NS.histact)) continue;
    const cur = out.get(q.subject.value);
    if (cur) cur.types.push(q.object.value);
    else out.set(q.subject.value, { iri: q.subject.value, category, types: [q.object.value], parents: [], domains: [], ranges: [], comments: [], labels: [], deprecated: false, replacedBy: [] });
  }
  for (const q of parsed.quads) {
    const t = out.get(q.subject.value);
    if (!t) continue;
    const p = q.predicate.value;
    if (p === `${NS.rdfs}subClassOf` || p === `${NS.rdfs}subPropertyOf`) t.parents.push(q.object.value);
    else if (p === `${NS.rdfs}domain`) t.domains.push(q.object.value);
    else if (p === `${NS.rdfs}range`) t.ranges.push(q.object.value);
    else if (p === `${NS.rdfs}comment`) t.comments.push(lit(q));
    else if (p === `${NS.rdfs}label` || p === `${NS.skos}prefLabel`) t.labels.push(lit(q));
    else if (p === `${NS.owl}deprecated`) t.deprecated = q.object.value === 'true';
    else if (p === `${NS.dcterms}isReplacedBy`) t.replacedBy.push(q.object.value);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------

export type BuildResult = {
  classes: OntologyClass[];
  properties: OntologyProperty[];
  sources: OntologySources;
  errors: string[];
  warnings: string[];
};

type Stmt = { p: string; o: Quad['object']; file: 'hisrepo' | 'overlay' | 'proposal' };

export function buildModel(inputs: ReturnType<typeof readInputs>): BuildResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const files: Array<[ParsedFile, Stmt['file']]> = [
    [inputs.hisrepo, 'hisrepo'],
    ...inputs.proposals.map((p) => [p, 'proposal'] as [ParsedFile, Stmt['file']]),
    [inputs.overlay, 'overlay'],
  ];

  const bySubject = new Map<string, Stmt[]>();
  const firstSeen = new Map<string, number>(); // ordering: overlay first, then HisRePO, then proposals
  const orderBase: Record<Stmt['file'], number> = { overlay: 0, hisrepo: 1e6, proposal: 2e6 };
  for (const [parsed, file] of files) {
    parsed.quads.forEach((q, i) => {
      if (q.subject.termType !== 'NamedNode') return;
      const s = q.subject.value;
      if (!bySubject.has(s)) bySubject.set(s, []);
      bySubject.get(s)!.push({ p: q.predicate.value, o: q.object, file });
      const rank = orderBase[file] + i;
      if (!firstSeen.has(s) || rank < firstSeen.get(s)!) firstSeen.set(s, rank);
      if (file === 'overlay' && q.predicate.value.startsWith(NS.histact) && !OVERLAY_PROPERTIES.has(q.predicate.value)) {
        errors.push(`histact-overlay.ttl: 知らない注釈 ${curie(q.predicate.value)}（${curie(s)}）。綴りを確かめてください`);
      }
      for (const t of [q.object]) {
        if (t.termType === 'NamedNode' && t.value.startsWith('https://schema.org/')) {
          warnings.push(`${path.basename(parsed.file)}: ${curie(s)} が https://schema.org/ の語 ${t.value} を参照しています（HistAct のデータは http://schema.org/）`);
        }
      }
    });
  }

  const stmts = (s: string, p: string, file?: Stmt['file']) => (bySubject.get(s) ?? []).filter((x) => x.p === p && (!file || x.file === file));
  const iris = (s: string, p: string) => [...new Set(stmts(s, p).filter((x) => x.o.termType === 'NamedNode').map((x) => x.o.value))];
  const typesIn = (s: string, file: Stmt['file']) => stmts(s, RDF_TYPE, file).map((x) => x.o.value);
  const langText = (s: string, p: string, untaggedAs?: 'en'): LangText | undefined => {
    const out: LangText = {};
    for (const x of stmts(s, p)) {
      if (x.o.termType !== 'Literal') continue;
      const lang = x.o.language ? x.o.language.split('-')[0] : untaggedAs;
      if (lang === 'ja' || lang === 'en') out[lang] ??= x.o.value.trim();
    }
    return out.ja || out.en ? out : undefined;
  };
  const one = (s: string, p: string) => stmts(s, p, 'overlay')[0]?.o;
  const bool = (s: string, p: string) => one(s, p)?.value === 'true';
  const int = (s: string, p: string) => {
    const v = one(s, p);
    if (!v) return undefined;
    const n = Number(v.value);
    if (!Number.isFinite(n)) errors.push(`histact-overlay.ttl: ${curie(s)} ${curie(p)} は数字にしてください（${v.value}）`);
    return n;
  };

  const classIris: string[] = [];
  const propertyIris: string[] = [];
  const sourceOf = (s: string): TermSource | null => {
    for (const f of ['hisrepo', 'proposal', 'overlay'] as const) {
      const t = typesIn(s, f);
      if (t.some((x) => CLASS_TYPES.has(x) || PROPERTY_TYPES.has(x))) return f;
    }
    return null;
  };
  for (const s of [...bySubject.keys()].sort((a, b) => firstSeen.get(a)! - firstSeen.get(b)!)) {
    if (s.startsWith(NS.histact) || s === HISREPO_BASE) continue;
    const types = stmts(s, RDF_TYPE).map((x) => x.o.value);
    const isClass = types.some((t) => CLASS_TYPES.has(t));
    const isProperty = types.some((t) => PROPERTY_TYPES.has(t));
    if (isClass && isProperty) errors.push(`${curie(s)} がクラスと属性の両方として宣言されています`);
    if (isClass) classIris.push(s);
    else if (isProperty) propertyIris.push(s);
    else if (types.some((t) => t === `${NS.owl}Ontology`)) continue;
    else {
      const inOverlay = (bySubject.get(s) ?? []).some((x) => x.file === 'overlay');
      if (inOverlay && s.startsWith(NS.hisrepo)) {
        errors.push(`histact-overlay.ttl: ${curie(s)} は HisRePO.ttl で宣言されていません（削除・改名された？）。オーバーレイから消すか、owl:Class / rdf:Property の型を書いてください`);
      } else if (inOverlay) {
        errors.push(`histact-overlay.ttl: ${curie(s)} の型が分かりません。owl:Class か rdf:Property などを書いてください`);
      }
    }
  }
  const classSet = new Set(classIris);

  // ----- classes -----
  const parentsOf = (c: string) => iris(c, `${NS.rdfs}subClassOf`);
  const treeParentOf = (c: string) => iris(c, H('treeParent'))[0];
  const kindCache = new Map<string, OntologyKind | null>();
  const kindOf = (c: string): OntologyKind | null => {
    if (kindCache.has(c)) return kindCache.get(c)!;
    const explicit = one(c, H('kind'))?.value;
    if (explicit) {
      if (explicit !== 'activity' && explicit !== 'entity' && explicit !== 'agent') errors.push(`histact-overlay.ttl: ${curie(c)} histact:kind "${explicit}" は activity / entity / agent のどれかにしてください`);
      kindCache.set(c, explicit as OntologyKind);
      return explicit as OntologyKind;
    }
    const seen = new Set<string>();
    const stack = [c];
    const reached = new Set<string>();
    while (stack.length) {
      const x = stack.pop()!;
      if (seen.has(x)) continue;
      seen.add(x);
      reached.add(x);
      stack.push(...parentsOf(x), ...(treeParentOf(x) ? [treeParentOf(x)!] : []));
    }
    const k = KIND_ROOTS.find(([, root]) => reached.has(root))?.[0] ?? null;
    kindCache.set(c, k);
    return k;
  };

  const classes: OntologyClass[] = classIris.map((iri) => {
    const c: OntologyClass = { iri, parents: parentsOf(iri), kind: kindOf(iri), source: sourceOf(iri) ?? 'overlay', inHisRePO: typesIn(iri, 'hisrepo').length > 0 };
    const label = langText(iri, `${NS.skos}prefLabel`);
    if (label) c.label = label;
    const hint = langText(iri, `${NS.skos}definition`);
    if (hint) c.hint = hint;
    const comment = langText(iri, `${NS.rdfs}comment`, 'en');
    if (comment) c.comment = comment;
    const ontologyLabel = langText(iri, `${NS.rdfs}label`, 'en');
    if (ontologyLabel) c.ontologyLabel = ontologyLabel;
    const hidden = stmts(iri, `${NS.skos}hiddenLabel`).map((x) => x.o.value);
    if (hidden.length) c.hiddenLabels = hidden;
    const tp = treeParentOf(iri);
    if (tp) c.treeParent = tp;
    const group = one(iri, H('entityGroup'))?.value;
    if (group) {
      if (group !== 'place' && group !== 'file') errors.push(`histact-overlay.ttl: ${curie(iri)} histact:entityGroup "${group}" は place / file のどちらかにしてください`);
      else c.entityGroup = group;
    }
    const chooserGroup = one(iri, H('chooserGroup'))?.value;
    if (chooserGroup) {
      const order = int(iri, H('chooserOrder'));
      if (order === undefined) errors.push(`histact-overlay.ttl: ${curie(iri)} に histact:chooserGroup があるのに histact:chooserOrder がありません`);
      c.chooser = { group: chooserGroup, order: order ?? 0 };
    }
    if (bool(iri, H('offerAsKind'))) c.offerAsKind = true;
    const bo = int(iri, H('browseOrder'));
    if (bo !== undefined) c.browseOrder = bo;
    if (stmts(iri, `${NS.owl}deprecated`).some((x) => x.o.value === 'true')) c.deprecated = true;
    const rb = iris(iri, `${NS.dcterms}isReplacedBy`)[0];
    if (rb) c.replacedBy = rb;
    if ((c.offerAsKind || c.browseOrder !== undefined) && !c.kind) {
      errors.push(`${curie(iri)}: 一覧に出す指定があるのに、作業・史料・人のどれか分かりません（rdfs:subClassOf か histact:treeParent を書いてください）`);
    }
    return c;
  });

  // ----- properties -----
  const properties: OntologyProperty[] = propertyIris.map((iri) => {
    const p: OntologyProperty = {
      iri,
      propertyTypes: [...new Set(stmts(iri, RDF_TYPE).map((x) => x.o.value).filter((t) => PROPERTY_TYPES.has(t)))],
      parents: iris(iri, `${NS.rdfs}subPropertyOf`),
      domains: iris(iri, `${NS.rdfs}domain`),
      ranges: iris(iri, `${NS.rdfs}range`),
      source: sourceOf(iri) ?? 'overlay',
      inHisRePO: typesIn(iri, 'hisrepo').length > 0,
    };
    const label = langText(iri, `${NS.skos}prefLabel`);
    if (label) p.label = label;
    const hint = langText(iri, `${NS.skos}definition`);
    if (hint) p.hint = hint;
    const comment = langText(iri, `${NS.rdfs}comment`, 'en');
    if (comment) p.comment = comment;
    const ontologyLabel = langText(iri, `${NS.rdfs}label`, 'en');
    if (ontologyLabel) p.ontologyLabel = ontologyLabel;
    if (bool(iri, H('isDate'))) p.isDate = true;
    const order = int(iri, H('predicateListOrder'));
    if (order !== undefined) {
      const suggested: SuggestedShape = {};
      const dt = iris(iri, H('suggestedDatatype'))[0];
      const nk = iris(iri, H('suggestedNodeKind'))[0];
      const cl = iris(iri, H('suggestedClass'))[0];
      if (dt) suggested.datatype = dt;
      if (nk) suggested.nodeKind = nk;
      if (cl) suggested.class = cl;
      p.predicateList = { order, suggested };
    }
    if (stmts(iri, `${NS.owl}deprecated`).some((x) => x.o.value === 'true')) p.deprecated = true;
    const rb = iris(iri, `${NS.dcterms}isReplacedBy`)[0];
    if (rb) p.replacedBy = rb;
    return p;
  });

  // Written-text properties: X rdfs:subPropertyOf+ hisrepo:dateAsWritten ; skos:related <date property>.
  const byIri = new Map(properties.map((p) => [p.iri, p]));
  const isDateText = (iri: string, seen = new Set<string>()): boolean => {
    if (seen.has(iri)) return false;
    seen.add(iri);
    return (byIri.get(iri)?.parents ?? []).some((q) => q === DATE_AS_WRITTEN || isDateText(q, seen));
  };
  for (const p of properties) {
    if (!isDateText(p.iri)) continue;
    const related = iris(p.iri, `${NS.skos}related`);
    if (related.length !== 1) {
      errors.push(`${curie(p.iri)}: 書かれたとおりの日付の属性には skos:related で日付の属性を 1 つ書いてください`);
      continue;
    }
    const date = byIri.get(related[0]);
    if (!date) {
      errors.push(`${curie(p.iri)}: skos:related ${curie(related[0])} が属性として宣言されていません`);
      continue;
    }
    if (date.dateTextProperty) errors.push(`${curie(date.iri)}: 書かれたとおりの日付の属性が 2 つあります（${curie(date.dateTextProperty)}, ${curie(p.iri)}）`);
    date.dateTextProperty = p.iri;
    p.dateOf = date.iri;
  }
  for (const p of properties) {
    if (p.isDate && !p.dateTextProperty) warnings.push(`${curie(p.iri)} は日付（histact:isDate）ですが、書かれたとおりの日付の属性がありません（原文は ${curie(p.iri)}Text に入ります）`);
    if (p.dateTextProperty && !p.isDate) warnings.push(`${curie(p.iri)} には書かれたとおりの日付の属性がありますが、histact:isDate true がありません`);
  }

  // ----- references and coverage -----
  for (const c of classes) {
    for (const ref of [c.treeParent, c.replacedBy].filter(Boolean) as string[]) {
      if (!classSet.has(ref)) errors.push(`${curie(c.iri)}: 参照先のクラス ${curie(ref)} が宣言されていません`);
    }
    if (c.deprecated && (c.offerAsKind || c.chooser)) warnings.push(`${curie(c.iri)} は owl:deprecated ですが、新しく登録する種類の候補に出ています（オーバーレイの histact:offerAsKind / histact:chooserGroup を外してください）`);
    if (c.inHisRePO && !c.label?.ja) warnings.push(`HisRePO.ttl のクラス ${curie(c.iri)} に日本語の名前（skos:prefLabel @ja）がありません`);
    if (c.label && (!c.label.ja || !c.label.en)) warnings.push(`${curie(c.iri)}: skos:prefLabel は @ja と @en の両方を書いてください`);
  }
  for (const p of properties) {
    if (p.predicateList?.suggested.class && !classSet.has(p.predicateList.suggested.class)) errors.push(`${curie(p.iri)}: histact:suggestedClass ${curie(p.predicateList.suggested.class)} が宣言されていません`);
    if (p.inHisRePO && !p.label?.ja) warnings.push(`HisRePO.ttl の属性 ${curie(p.iri)} に日本語の名前（skos:prefLabel @ja）がありません`);
    if (p.label && (!p.label.ja || !p.label.en)) warnings.push(`${curie(p.iri)}: skos:prefLabel は @ja と @en の両方を書いてください`);
  }
  const notInHisRePO = [...classes, ...properties].filter((t) => t.iri.startsWith(NS.hisrepo) && !t.inHisRePO);
  if (notInHisRePO.length) {
    warnings.push(
      `hisrepo: の名前空間にあるが HisRePO.ttl に無い語（${notInHisRePO.length}）: ` +
        notInHisRePO.map((t) => `${curie(t.iri)}${t.source === 'proposal' ? '（提案中）' : ''}`).join(', ')
    );
  }

  const src = inputs.source;
  const rel = (f: string) => path.relative(ROOT, f);
  const sources: OntologySources = {
    hisrepo: {
      file: rel(inputs.hisrepo.file),
      sha256: sha256(inputs.hisrepo.text),
      url: (src.url as string) ?? HISREPO_RAW_URL,
      commit: src.commit ?? null,
      commitDate: src.commitDate ?? null,
      fetchedAt: src.fetchedAt ?? null,
    },
    overlay: { file: rel(inputs.overlay.file), sha256: sha256(inputs.overlay.text) },
    proposals: inputs.proposals.map((p) => ({ file: rel(p.file), sha256: sha256(p.text) })),
  };
  return { classes, properties, sources, errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const TERM_PREFIXES = ['rdf', 'rdfs', 'owl', 'skos', 'prov', 'schema', 'dcterms', 'dc', 'foaf', 'cito', 'hico', 'hisrepo'] as const;

export function renderGenerated(model: BuildResult): string {
  const term: Record<string, Record<string, string>> = {};
  for (const t of [...model.classes, ...model.properties]) {
    for (const prefix of TERM_PREFIXES) {
      const ns = NS[prefix];
      const local = t.iri.slice(ns.length);
      if (t.iri.startsWith(ns) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(local)) {
        (term[prefix] ??= {})[local] = t.iri;
        break;
      }
    }
  }
  const lines = (items: unknown[]) => items.map((x) => `  ${JSON.stringify(x)},`).join('\n');
  const termBody = Object.entries(term)
    .map(([prefix, names]) => `  ${prefix}: {\n${Object.entries(names).map(([k, v]) => `    ${k}: ${JSON.stringify(v)},`).join('\n')}\n  },`)
    .join('\n');
  return `// Generated by \`npm run ontology:build\` from ontology/*.ttl. Do not edit by hand.
// How to change the ontology or the names on screen: docs/ontology/README.md
import type { OntologyClass, OntologyProperty, OntologySources } from './types';

export const ONTOLOGY_SOURCES: OntologySources = ${JSON.stringify(model.sources, null, 2)};

export const ONTOLOGY_CLASSES: readonly OntologyClass[] = [
${lines(model.classes)}
];

export const ONTOLOGY_PROPERTIES: readonly OntologyProperty[] = [
${lines(model.properties)}
];

/**
 * IRIs of every class and property above, by prefix. Code refers to terms
 * through this object (TERM.hisrepo.Collecting), so a term removed from the
 * ontology becomes a type error at the place that still uses it.
 */
export const TERM = {
${termBody}
} as const;
`;
}
