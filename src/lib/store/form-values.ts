/**
 * Convert between edit-form values and RDF props.
 *
 * Forms submit `values: { [predicateIri]: FieldValue[] }`, where a value is a
 * plain string (interpreted through the profile) or an explicit term
 * `{ value, type?: 'uri'|'literal', datatype?, lang? }`. Each submitted
 * predicate's value list is replaced as a whole; predicates that are not
 * submitted are left untouched, so editing through a profile that covers only
 * some predicates never deletes the others.
 */
import { NS, XSD_DATETIME, literal, normalizeProvUri, type Props, type RdfTerm } from '@/lib/rdf/terms';
import type { PropertyShape } from '@/types/activity';
import { DATE_DATATYPES, KNOWN_DATE_PREDICATES, dateTextPredicate, isValidDateLexical, parseHistoricalDate, textForValue } from '@/lib/dates';

export type ExplicitValue = { value: string; type?: 'uri' | 'literal'; datatype?: string; lang?: string };
export type FieldValue = string | ExplicitValue;
export type FieldValues = Record<string, FieldValue[]>;

const lexical = (v: FieldValue) => (typeof v === 'string' ? v : v.value);

export function isFieldValuesShape(values: unknown): values is FieldValues {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return false;
  return Object.values(values).every(
    (list) =>
      Array.isArray(list) &&
      list.every(
        (v) =>
          typeof v === 'string' ||
          (v && typeof v === 'object' && typeof v.value === 'string' &&
            (v.type === undefined || v.type === 'uri' || v.type === 'literal') &&
            (v.datatype === undefined || typeof v.datatype === 'string') &&
            (v.lang === undefined || typeof v.lang === 'string'))
      )
  );
}
export type FieldError = { path: string; message: string };

const IRI_RE = /^[a-z][a-z0-9+.-]*:[^\s<>"{}|\\^`]*$/i;

export function isIri(value: string): boolean {
  return IRI_RE.test(value);
}

export function expectsIri(shape: PropertyShape | undefined, value: string): boolean {
  if (shape?.nodeKind === `${NS.sh}IRI` || shape?.class) return true;
  if (shape?.datatype === `${NS.xsd}anyURI`) return false;
  if (shape?.datatype) return false;
  return /^(https?|urn):/i.test(value);
}

/**
 * Date fields: a profile datatype of the date family (xsd:date, xsd:dateTime,
 * xsd:gYear, xsd:gYearMonth, EDTF), or a well-known date predicate
 * (prov:startedAtTime …) without a profile datatype. Plain strings sent to
 * them are read as historical dates (天保5年, 1834年頃, 2026/9/10) and stored
 * as normalized typed literals; see docs/design/architecture.md
 * 「歴史的な日付の持ち方」.
 */
export function isDateField(shape: PropertyShape | undefined, path: string): boolean {
  if (shape?.datatype) return DATE_DATATYPES.has(shape.datatype);
  if (shape?.class || shape?.nodeKind === `${NS.sh}IRI`) return false;
  return KNOWN_DATE_PREDICATES.has(path);
}

function toTerm(shape: PropertyShape | undefined, raw: FieldValue, previous: RdfTerm[], path = ''): RdfTerm {
  if (typeof raw !== 'string') {
    const value = raw.value.trim();
    if (raw.type === 'uri') return { type: 'uri', value };
    if (raw.lang || raw.datatype || raw.type === 'literal') return literal(value, raw.datatype ?? null, raw.lang ?? null);
    raw = value;
  }
  const value = raw.trim();
  // Keep the stored term (datatype, language tag) when the lexical value did not change.
  const same = previous.find((t) => t.value === value);
  if (same) return same;
  if (isDateField(shape, path)) {
    const parsed = parseHistoricalDate(value);
    if (parsed?.ok) return literal(parsed.value, parsed.datatype);
  }
  if (expectsIri(shape, value)) return { type: 'uri', value };
  return literal(value, shape?.datatype ?? null);
}

export function validateValues(values: FieldValues, shapes: PropertyShape[]): FieldError[] {
  const errors: FieldError[] = [];
  const byPath = new Map(shapes.map((s) => [s.path, s]));
  for (const shape of shapes) {
    const list = (values[shape.path] ?? []).map(lexical).filter((v) => v.trim() !== '');
    if (shape.minCount && list.length < shape.minCount && shape.path in values) {
      errors.push({ path: shape.path, message: `「${shape.name}」は必須です` });
    }
    if (shape.maxCount && list.length > shape.maxCount) {
      errors.push({ path: shape.path, message: `「${shape.name}」は ${shape.maxCount} 件までです` });
    }
  }
  for (const [path, list] of Object.entries(values)) {
    if (!isIri(path)) errors.push({ path, message: `述語が IRI ではありません: ${path}` });
    const shape = byPath.get(path);
    for (const v of list) {
      const value = lexical(v).trim();
      if (!value) continue;
      const explicitIri = typeof v !== 'string' && v.type === 'uri';
      const explicitLiteral = typeof v !== 'string' && (v.type === 'literal' || !!v.lang || !!v.datatype);
      if (typeof v !== 'string' && v.datatype && !isIri(v.datatype)) {
        errors.push({ path, message: `datatype が IRI ではありません: ${v.datatype}` });
      }
      if (typeof v !== 'string' && v.lang && !/^[a-z]{2,8}(-[a-z0-9]{1,8})*$/i.test(v.lang)) {
        errors.push({ path, message: `言語タグが不正です: ${v.lang}` });
      }
      if ((explicitIri || (!explicitLiteral && expectsIri(shape, value))) && !isIri(value)) {
        errors.push({ path, message: `「${shape?.name ?? path}」には URI を入力してください` });
      }
      const datatype = typeof v !== 'string' && v.datatype ? v.datatype : shape?.datatype;
      if (typeof v === 'string' && isDateField(shape, path) && shape?.datatype) {
        // Plain strings on a date field are read as historical dates.
        const parsed = parseHistoricalDate(value);
        if (!parsed?.ok && Number.isNaN(Date.parse(value))) {
          errors.push({ path, message: `「${shape.name ?? path}」の日付が読み取れません: ${value}（例: 2026-09-10、天保5年、1834年頃、天保年間、前44年、2世紀中頃）` });
        }
      } else if (typeof v !== 'string' && v.datatype && DATE_DATATYPES.has(v.datatype) && !isValidDateLexical(value, v.datatype)) {
        errors.push({ path, message: `「${shape?.name ?? path}」の日付の書き方が型 ${v.datatype} に合いません: ${value}` });
      } else if (datatype === XSD_DATETIME && Number.isNaN(Date.parse(value))) {
        errors.push({ path, message: `「${shape?.name ?? path}」の日時が読み取れません` });
      }
    }
  }
  return errors;
}

/** Required-field check for creation: every sh:minCount must be satisfied. */
export function validateRequired(values: FieldValues, shapes: PropertyShape[]): FieldError[] {
  return shapes
    .filter((s) => s.minCount && (values[s.path] ?? []).filter((v) => lexical(v).trim()).length < s.minCount)
    .map((s) => ({ path: s.path, message: `「${s.name}」は必須です` }));
}

export function applyValues(props: Props, values: FieldValues, shapes: PropertyShape[]): Props {
  const next: Props = structuredClone(props);
  const byPath = new Map(shapes.map((s) => [s.path, s]));
  const submitted = new Set(Object.keys(values).map(normalizeProvUri));
  for (const [rawPath, list] of Object.entries(values)) {
    const path = normalizeProvUri(rawPath);
    const shape = byPath.get(path);
    const filled = list.filter((v) => lexical(v).trim() !== '');
    const terms = filled.map((v) => toTerm(shape, v, props[path] ?? [], path));
    if (terms.length) next[path] = terms;
    else delete next[path];

    // The written text of historical dates, unless the caller sends it itself.
    const textPath = dateTextPredicate(path);
    if (!isDateField(shape, path) || submitted.has(textPath)) continue;
    const oldTexts = (props[textPath] ?? []).map((t) => t.value);
    const texts: string[] = [];
    filled.forEach((v, i) => {
      const term = terms[i];
      if (typeof v === 'string') {
        const parsed = parseHistoricalDate(v);
        if (parsed?.ok && parsed.keepText && term.value === parsed.value) texts.push(parsed.text);
        else if (term === (props[path] ?? []).find((t) => t.value === v.trim())) {
          // unchanged stored value re-sent as a string: keep its text
          const kept = textForValue(term.value, oldTexts);
          if (kept) texts.push(kept);
        }
      } else {
        const kept = textForValue(term.value, oldTexts);
        if (kept) texts.push(kept);
      }
    });
    const unique = [...new Set(texts)];
    if (unique.length) next[textPath] = unique.map((t) => literal(t));
    else delete next[textPath];
  }
  return next;
}

export function stampTimestamps(props: Props, opts: { created: boolean }): Props {
  const now = literal(new Date().toISOString(), XSD_DATETIME);
  const next = { ...props, [`${NS.dcterms}modified`]: [now] };
  if (opts.created) next[`${NS.dcterms}created`] = [now];
  return next;
}
