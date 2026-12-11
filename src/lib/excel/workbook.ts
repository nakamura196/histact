/**
 * 「Excel から取り込む」: the workbook layout (template) and its conversion to RDF.
 *
 * Sheets
 *   作業の記録     記録の名前（必須） / 作業の種類 / 説明 / 関わった人 / 開始日 / 終了日 / 場所 / 使った史料 / できた成果
 *   史料・成果物   名前（必須） / 種類 / 説明 / 所蔵機関 / 成立年代 / 請求記号
 *   参加者（参照用）  GakuNin RDM の参加者（関わった人の欄で名前を使えます）
 *
 * Researchers refer to people, places and sources by name. A name is resolved to
 *   1. a row of the 史料・成果物 sheet, 2. an existing record of the project with that title,
 *   3. an RDM participant, or 4. a new record (reported as a warning).
 * IRIs are derived from the project, kind and name (and the start date for work records),
 * so importing the same file twice does not create duplicates.
 *
 * Runs in the browser (「Excel から取り込む」 page, lazy chunk with exceljs) and in the CLI
 * (`hisrepo excel convert`); the API only receives the resulting subjects as JSON batches
 * (POST /api/projects/{id}/rdf/import).
 */
import type ExcelJS from 'exceljs';
import { NS, literal, uri, type RdfTerm } from '@/lib/rdf/terms';
import type { ParsedSubject } from '@/lib/rdf/serialize';
import { sha256Hex } from '@/lib/sha256';
import { dateTextPredicate, parseHistoricalDate } from '@/lib/dates';
import { CLASS_TERMS, KIND_GROUPS, PREDICATE_TERMS } from '@/lib/ui/glossary';
import { CLASS_BY_IRI, TERM } from '@/lib/ontology';

// Ontology terms (src/lib/ontology): a term removed from the ontology is a type error here.
const h = (n: keyof typeof TERM.hisrepo): string => TERM.hisrepo[n];
const P = (n: keyof typeof TERM.prov): string => TERM.prov[n];
const S = (n: keyof typeof TERM.schema): string => TERM.schema[n];

export const SHEETS = { work: '作業の記録', source: '史料・成果物', people: '参加者（参照用）' } as const;
/** Rows whose first cell starts with this are examples and are never imported. */
export const EXAMPLE_MARK = '（記入例）';

/** Column names: field names from the glossary, so the sheet says what the form and detail page say (N-09). */
const field = (iri: string) => PREDICATE_TERMS[iri].ja;
export const WORK_COLUMNS = [
  '記録の名前（必須）', '作業の種類', field(S('description')), field(P('wasAssociatedWith')), field(P('startedAtTime')),
  field(P('endedAtTime')), field(P('atLocation')), field(P('used')), field(P('generated')),
] as const;
export const SOURCE_COLUMNS = ['名前（必須）', '種類', field(S('description')), field(S('holdingArchive')), field(S('dateCreated')), field(S('identifier'))] as const;

/** Kinds offered in the dropdowns: the kind chooser cards (glossary KIND_GROUPS), one entry per name. */
function cardClasses(kind: 'activity' | 'entity', groups: string[]): string[] {
  const seen = new Set<string>();
  return KIND_GROUPS[kind]
    .filter((g) => groups.includes(g.key))
    .flatMap((g) => g.classes)
    .filter((c) => CLASS_TERMS[c] && !seen.has(CLASS_TERMS[c].ja) && seen.add(CLASS_TERMS[c].ja));
}
export const WORK_CLASSES = cardClasses('activity', ['activitySources', 'activityThinking', 'activityWriting']);
export const SOURCE_CLASSES = [...cardClasses('entity', ['entitySources', 'entityFindings']), P('Entity')];
/** Kind of a record first named in 「できた成果」 (an output of the work, not a source). */
const DEFAULT_OUTPUT_CLASS = h('HistoricalKnowledge');

/** Names offered in the dropdowns (glossary, Japanese). */
export const workKindNames = () => WORK_CLASSES.map((c) => CLASS_TERMS[c].ja);
export const sourceKindNames = () => SOURCE_CLASSES.map((c) => CLASS_TERMS[c].ja);

const norm = (s: string) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

function classByName(name: string, candidates: string[]): string | null {
  const n = norm(name);
  for (const c of candidates) {
    const t = CLASS_TERMS[c];
    const local = c.split(/[#/]/).pop() ?? '';
    if (t && (norm(t.ja) === n || norm(t.en) === n || norm(t.ja.replace(/（.*?）/g, '')) === n)) return c;
    if (norm(local) === n) return c;
  }
  // Other accepted words (older templates): skos:hiddenLabel in ontology/histact-overlay.ttl.
  const trimmed = name.trim();
  return candidates.find((c) => CLASS_BY_IRI.get(c)?.hiddenLabels?.includes(trimmed)) ?? null;
}

export type ConvertIssue = { sheet: string; row: number; column: string; message: string };

export type ExistingRecord = { uri: string; label: string; kind: 'activity' | 'entity' | 'agent'; types: string[] };
export type Participant = { name: string; uri: string };

export type ConvertResult = {
  subjects: ParsedSubject[];
  stats: { activities: number; entities: number; agents: number; places: number; newReferences: number };
  errors: ConvertIssue[];
  warnings: ConvertIssue[];
};

function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v instanceof Date) return v.toISOString();
  if (v && typeof v === 'object' && 'richText' in v && Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('').trim();
  if (v && typeof v === 'object' && 'hyperlink' in v && typeof v.hyperlink === 'string') {
    return (('text' in v && typeof v.text === 'string' ? v.text : v.hyperlink) as string).trim();
  }
  return (cell.text ?? '').trim();
}

const splitList = (s: string) =>
  s
    .split(/[,、，;；\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** A date cell read as a typed literal plus the written text to keep (storage rule of src/lib/dates). */
export type DateCell = { term: RdfTerm; text: string | null };

/**
 * Dates as researchers write them in Excel: a date cell, 1834, 1834-05, 2026-09-10,
 * 2026/9/10, 2026年9月10日, 天保5年, 1834年頃, 天保年間, 不明 … (src/lib/dates).
 * Returns the normalized typed literal and, when the text says more than the value
 * (era, 頃, 年間 …), the text to keep under `dateTextPredicate`. Null when unreadable.
 */
export function dateLiteral(value: string, cell?: ExcelJS.Cell): DateCell | null {
  if (cell?.value instanceof Date) {
    const d = cell.value;
    const midnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
    return { term: midnight ? literal(d.toISOString().slice(0, 10), `${NS.xsd}date`) : literal(d.toISOString(), `${NS.xsd}dateTime`), text: null };
  }
  const parsed = parseHistoricalDate(value);
  if (!parsed?.ok) return null;
  return { term: literal(parsed.value, parsed.datatype), text: parsed.keepText ? parsed.text : null };
}

const DATE_EXAMPLES = '書き方の例: 1834、1834-05、2026/9/10、天保5年、1834年頃、天保年間';

/** Stable UUID-shaped id from text (same project + kind + name -> same IRI). */
function stableId(...parts: string[]): string {
  const hex = sha256Hex(parts.join('\u0000'));
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const isExample = (s: string) => s.startsWith(EXAMPLE_MARK) || /^\(example\)/i.test(s);

export function convertWorkbook(
  workbook: ExcelJS.Workbook,
  opts: { projectId: string; graphUri: string; existing: ExistingRecord[]; participants?: Participant[] }
): ConvertResult {
  const { projectId, graphUri } = opts;
  const errors: ConvertIssue[] = [];
  const warnings: ConvertIssue[] = [];
  const subjects = new Map<string, ParsedSubject>();
  const subject = (u: string): ParsedSubject => {
    let s = subjects.get(u);
    if (!s) subjects.set(u, (s = { uri: u, types: [], props: {} }));
    return s;
  };
  const add = (s: ParsedSubject, p: string, t: RdfTerm) => {
    const list = (s.props[p] ??= []);
    if (!list.some((x) => x.type === t.type && x.value === t.value)) list.push(t);
  };
  const addDate = (s: ParsedSubject, p: string, date: DateCell) => {
    add(s, p, date.term);
    if (date.text) add(s, dateTextPredicate(p), literal(date.text));
  };
  const addType = (s: ParsedSubject, t: string) => {
    if (!s.types.includes(t)) s.types.push(t);
  };
  const stats = { activities: 0, entities: 0, agents: 0, places: 0, newReferences: 0 };

  const workSheet = workbook.getWorksheet(SHEETS.work) ?? workbook.getWorksheet('Activity');
  const sourceSheet = workbook.getWorksheet(SHEETS.source) ?? workbook.getWorksheet('Entity');
  if (!workSheet && !sourceSheet) {
    errors.push({ sheet: '-', row: 0, column: '-', message: `「${SHEETS.work}」シートも「${SHEETS.source}」シートも見つかりません。HistAct のテンプレートを使ってください` });
    return { subjects: [], stats, errors, warnings };
  }
  if (workSheet?.name === 'Activity' || sourceSheet?.name === 'Entity') {
    errors.push({ sheet: 'Activity', row: 1, column: '-', message: '古い形式のテンプレートです。この画面から新しいテンプレートを入手して書き写してください' });
    return { subjects: [], stats, errors, warnings };
  }

  const existingByLabel = new Map<string, ExistingRecord[]>();
  for (const r of opts.existing) existingByLabel.set(norm(r.label), [...(existingByLabel.get(norm(r.label)) ?? []), r]);
  // Participants: given by the caller, plus the 参加者（参照用） sheet of the template (名前 / RDM のページ).
  const participants = new Map((opts.participants ?? []).map((p) => [norm(p.name), p]));
  workbook.getWorksheet(SHEETS.people)?.eachRow((row, n) => {
    const name = cellText(row.getCell(1));
    const page = cellText(row.getCell(2));
    if (n > 1 && name && /^https?:\/\//i.test(page) && !participants.has(norm(name))) participants.set(norm(name), { name, uri: page });
  });

  // --- 史料・成果物 sheet first, so work rows can refer to its names ---------------------------
  const sheetSources = new Map<string, string>();
  sourceSheet?.eachRow((row, n) => {
    if (n === 1) return;
    const cells = SOURCE_COLUMNS.map((_, i) => cellText(row.getCell(i + 1)));
    const [name, kindName, description, holding, dateCreated, identifier] = cells;
    const col = (i: number) => SOURCE_COLUMNS[i];
    if (!cells.some(Boolean) || isExample(name)) return;
    if (!name) {
      errors.push({ sheet: SHEETS.source, row: n, column: col(0), message: '名前が空です' });
      return;
    }
    const u = `${graphUri}entities/${stableId(projectId, 'entity', name)}`;
    const s = subject(u);
    let cls = kindName ? classByName(kindName, SOURCE_CLASSES) : h('PrimarySource');
    if (!cls) {
      warnings.push({ sheet: SHEETS.source, row: n, column: col(1), message: `種類「${kindName}」が分からないため「${CLASS_TERMS[P('Entity')].ja}」として入れます` });
      cls = P('Entity');
    }
    addType(s, cls);
    add(s, `${NS.rdfs}label`, literal(name));
    if (description) add(s, S('description'), literal(description));
    if (identifier) add(s, S('identifier'), literal(identifier));
    if (dateCreated) {
      const date = dateLiteral(dateCreated, row.getCell(5));
      if (date) addDate(s, S('dateCreated'), date);
      else {
        add(s, S('dateCreated'), literal(dateCreated));
        warnings.push({ sheet: SHEETS.source, row: n, column: col(4), message: `「${dateCreated}」を日付として読めなかったため、書かれたとおりの文字で入れます（${DATE_EXAMPLES}）` });
      }
    }
    if (holding) add(s, S('holdingArchive'), uri(place(holding, { sheet: SHEETS.source, row: n, column: col(3) })));
    sheetSources.set(norm(name), u);
    stats.entities++;
  });

  function newRecord(kind: 'entity' | 'agent' | 'place', name: string, issue: Omit<ConvertIssue, 'message'>, entityClass = h('Source')): string {
    const segment = kind === 'entity' ? 'entities' : kind === 'agent' ? 'agents' : 'places';
    const u = `${graphUri}${segment}/${stableId(projectId, kind, name)}`;
    if (!subjects.has(u)) {
      const s = subject(u);
      addType(s, kind === 'entity' ? entityClass : kind === 'agent' ? P('Person') : P('Location'));
      add(s, `${NS.rdfs}label`, literal(name));
      stats.newReferences++;
      if (kind === 'agent') stats.agents++;
      if (kind === 'place') stats.places++;
      const what = kind === 'entity' ? (CLASS_TERMS[entityClass]?.ja ?? '史料・成果物') : kind === 'agent' ? '人・組織' : '場所・所蔵機関';
      warnings.push({ ...issue, message: `「${name}」はまだ登録がないため、新しい${what}として登録します` });
    }
    return u;
  }

  function pickExisting(name: string, accept: (r: ExistingRecord) => boolean): string | null {
    return existingByLabel.get(norm(name))?.find(accept)?.uri ?? null;
  }

  function source(name: string, issue: Omit<ConvertIssue, 'message'>, entityClass?: string): string {
    if (/^https?:\/\//i.test(name)) return name;
    return sheetSources.get(norm(name)) ?? pickExisting(name, (r) => r.kind === 'entity') ?? newRecord('entity', name, issue, entityClass);
  }
  function person(name: string, issue: Omit<ConvertIssue, 'message'>): string {
    if (/^https?:\/\//i.test(name)) return name;
    const existing = pickExisting(name, (r) => r.kind === 'agent');
    if (existing) return existing;
    const p = participants.get(norm(name));
    if (p) {
      const s = subject(p.uri);
      if (!s.types.length) {
        addType(s, P('Person'));
        add(s, `${NS.rdfs}label`, literal(p.name));
        stats.agents++;
      }
      return p.uri;
    }
    return newRecord('agent', name, issue);
  }
  function place(name: string, issue: Omit<ConvertIssue, 'message'>): string {
    if (/^https?:\/\//i.test(name)) return name;
    const isPlace = (r: ExistingRecord) => r.types.includes(P('Location')) || r.types.includes(S('Place'));
    return pickExisting(name, isPlace) ?? pickExisting(name, (r) => r.kind !== 'activity') ?? newRecord('place', name, issue);
  }

  // --- 作業の記録 ------------------------------------------------------------------------------
  workSheet?.eachRow((row, n) => {
    if (n === 1) return;
    const cells = WORK_COLUMNS.map((_, i) => cellText(row.getCell(i + 1)));
    const [name, kindName, description, people, start, end, location, used, generated] = cells;
    const col = (i: number) => WORK_COLUMNS[i];
    const at = (i: number) => ({ sheet: SHEETS.work, row: n, column: col(i) });
    if (!cells.some(Boolean) || isExample(name)) return;
    if (!name) {
      errors.push({ ...at(0), message: '記録の名前が空です' });
      return;
    }
    const startLit = start ? dateLiteral(start, row.getCell(5)) : null;
    const endLit = end ? dateLiteral(end, row.getCell(6)) : null;
    if (start && !startLit) errors.push({ ...at(4), message: `「${start}」を日付として読めませんでした（${DATE_EXAMPLES}）` });
    if (end && !endLit) errors.push({ ...at(5), message: `「${end}」を日付として読めませんでした（${DATE_EXAMPLES}）` });

    const s = subject(`${graphUri}activities/${stableId(projectId, 'activity', name, startLit?.term.value ?? '')}`);
    let cls = kindName ? classByName(kindName, WORK_CLASSES) : P('Activity');
    if (!cls) {
      warnings.push({ ...at(1), message: `作業の種類「${kindName}」が分からないため「${CLASS_TERMS[P('Activity')].ja}」として入れます` });
      cls = P('Activity');
    }
    addType(s, cls);
    add(s, `${NS.rdfs}label`, literal(name));
    if (description) add(s, S('description'), literal(description));
    if (startLit) addDate(s, P('startedAtTime'), startLit);
    if (endLit) addDate(s, P('endedAtTime'), endLit);
    for (const x of splitList(people)) add(s, P('wasAssociatedWith'), uri(person(x, at(3))));
    for (const x of splitList(location)) add(s, P('atLocation'), uri(place(x, at(6))));
    for (const x of splitList(used)) add(s, P('used'), uri(source(x, at(7))));
    for (const x of splitList(generated)) add(s, P('generated'), uri(source(x, at(8), DEFAULT_OUTPUT_CLASS)));
    stats.activities++;
  });

  return { subjects: [...subjects.values()], stats, errors, warnings };
}

