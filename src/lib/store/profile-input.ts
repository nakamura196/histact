/**
 * Validation and normalisation of profile (SHACL NodeShape) edit payloads.
 * Pure functions: shared by the REST API, Turtle import and the editor UI.
 */
import { NS } from '@/lib/rdf/terms';
import { isValueKind, kindShape, matchTemplate, type ValueKind } from '@/lib/profiles/standard/fields';

export type PropertyInput = {
  /** IRI of an existing sh:PropertyShape of this profile, to keep its identity on update. */
  uri?: string | null;
  /** Predicate IRI. '' = assign automatically on save (well-known predicate or a new project term). */
  path: string;
  name: string;
  description?: string | null;
  datatype?: string | null;
  nodeKind?: string | null;
  class?: string | null;
  minCount?: number | null;
  maxCount?: number | null;
  order?: number | null;
  /** sh:in — the allowed values (「選択肢から選ぶ」). undefined = keep what is stored. */
  in?: string[] | null;
  /** dash:singleLine. false = multi-line text (「長い文章」). */
  singleLine?: boolean | null;
};

export type ProfileInput = {
  label: string;
  targetClass: string | null;
  description?: string | null;
  properties: PropertyInput[];
};

export type InputError = { path: string; message: string };

export const KNOWN_DATATYPES: Array<{ iri: string; label: string }> = [
  { iri: `${NS.xsd}string`, label: 'テキスト (xsd:string)' },
  { iri: `${NS.rdf}langString`, label: '言語タグ付きテキスト (rdf:langString)' },
  { iri: `${NS.xsd}dateTime`, label: '日時 (xsd:dateTime)' },
  { iri: `${NS.xsd}date`, label: '日付 (xsd:date)' },
  { iri: `${NS.xsd}integer`, label: '整数 (xsd:integer)' },
  { iri: `${NS.xsd}decimal`, label: '小数 (xsd:decimal)' },
  { iri: `${NS.xsd}boolean`, label: '真偽値 (xsd:boolean)' },
  { iri: `${NS.xsd}anyURI`, label: 'URL 文字列 (xsd:anyURI)' },
];

export const KNOWN_NODE_KINDS: Array<{ iri: string; label: string }> = [
  { iri: `${NS.sh}IRI`, label: 'IRI（他のリソースへのリンク）' },
  { iri: `${NS.sh}Literal`, label: 'リテラル' },
  { iri: `${NS.sh}BlankNode`, label: '空白ノード' },
  { iri: `${NS.sh}BlankNodeOrIRI`, label: '空白ノードまたは IRI' },
  { iri: `${NS.sh}IRIOrLiteral`, label: 'IRI またはリテラル' },
  { iri: `${NS.sh}BlankNodeOrLiteral`, label: '空白ノードまたはリテラル' },
];

const DATATYPE_SET = new Set(KNOWN_DATATYPES.map((d) => d.iri));
const NODE_KIND_SET = new Set(KNOWN_NODE_KINDS.map((d) => d.iri));

const IRI_RE = /^[a-z][a-z0-9+.-]*:[^\s<>"{}|\\^`]*$/i;

/** Expand `prefix:local` for the well-known prefixes; anything else is returned unchanged. */
export function expandCurie(value: string): string {
  const m = /^([a-z][a-z0-9]*):([^/].*)?$/i.exec(value);
  if (!m) return value;
  const ns = (NS as Record<string, string>)[m[1]];
  return ns ? ns + (m[2] ?? '') : value;
}

export function isIriString(value: unknown): value is string {
  return typeof value === 'string' && IRI_RE.test(value);
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

function intOrNull(v: unknown): number | null | 'invalid' {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : 'invalid';
}

/**
 * Parse an untrusted JSON body into a ProfileInput.
 * `requireTargetClass` is true for creation; updates may leave an existing
 * shape without one (legacy data), which the UI flags.
 */
export function parseProfileInput(
  body: unknown,
  opts: { requireTargetClass: boolean }
): { ok: true; value: ProfileInput } | { ok: false; errors: InputError[] } {
  const errors: InputError[] = [];
  const b = (body ?? {}) as Record<string, unknown>;

  const label = str(b.label);
  if (!label) errors.push({ path: 'label', message: '名前（label）を入れてください' });

  let targetClass = str(b.targetClass);
  if (targetClass) {
    targetClass = expandCurie(targetClass);
    if (!isIriString(targetClass)) errors.push({ path: 'targetClass', message: `記録の種類（targetClass）は IRI で書いてください: ${targetClass}` });
  } else if (opts.requireTargetClass) {
    errors.push({ path: 'targetClass', message: 'どの記録の種類に使うか（targetClass）を選んでください' });
  }

  if (b.description !== undefined && b.description !== null && typeof b.description !== 'string') {
    errors.push({ path: 'description', message: 'description は文字列で指定してください' });
  }

  if (!Array.isArray(b.properties)) {
    errors.push({ path: 'properties', message: 'properties は配列で指定してください' });
    return { ok: false, errors };
  }

  const properties: PropertyInput[] = [];
  const seenPaths = new Map<string, number>();
  const seenUris = new Set<string>();
  b.properties.forEach((raw, i) => {
    const at = (f: string) => `properties[${i}].${f}`;
    const p = { ...((raw ?? {}) as Record<string, unknown>) };
    const pathRaw = str(p.path);
    const path = pathRaw ? expandCurie(pathRaw) : null;
    const nameRaw = str(p.name);
    if (!path && !nameRaw) errors.push({ path: at('name'), message: `${i + 1} 番目の項目: 項目名を入れてください` });
    else if (path && !isIriString(path)) {
      errors.push({ path: at('path'), message: `${i + 1} 番目の項目: 項目の識別子（path）は IRI で書いてください: ${path}` });
    } else if (path && seenPaths.has(path)) {
      errors.push({ path: at('path'), message: `${i + 1} 番目の項目: ${seenPaths.get(path)! + 1} 番目の項目と同じ識別子です（${path}）` });
    } else if (path) seenPaths.set(path, i);

    const name = nameRaw ?? (path ? path.split(/[/#]/).pop() || path : '');

    // valueKind fills datatype / nodeKind / class only when none of them is given.
    let valueKind: ValueKind | null = null;
    if (p.valueKind !== undefined && p.valueKind !== null && p.valueKind !== '') {
      if (isValueKind(p.valueKind)) valueKind = p.valueKind;
      else errors.push({ path: at('valueKind'), message: `${i + 1} 番目の項目: valueKind が不明です: ${String(p.valueKind)}` });
    }
    const explicitShape = str(p.datatype) || str(p.nodeKind) || str(p.class);
    if (!valueKind && !explicitShape && !path) valueKind = matchTemplate(name)?.kind ?? 'text';
    const fromKind = valueKind && !explicitShape ? kindShape(valueKind) : null;
    if (fromKind) Object.assign(p, { datatype: fromKind.datatype, nodeKind: fromKind.nodeKind, class: fromKind.class });

    const datatype = str(p.datatype) ? expandCurie(str(p.datatype)!) : null;
    if (datatype && !DATATYPE_SET.has(datatype)) {
      errors.push({ path: at('datatype'), message: `${i + 1} 番目の項目: 未対応のデータ型です: ${datatype}` });
    }
    const nodeKind = str(p.nodeKind) ? expandCurie(str(p.nodeKind)!) : null;
    if (nodeKind && !NODE_KIND_SET.has(nodeKind)) {
      errors.push({ path: at('nodeKind'), message: `${i + 1} 番目の項目: sh:nodeKind の値が不正です: ${nodeKind}` });
    }
    const cls = str(p.class) ? expandCurie(str(p.class)!) : null;
    if (cls && !isIriString(cls)) errors.push({ path: at('class'), message: `${i + 1} 番目の項目: sh:class が IRI ではありません: ${cls}` });
    if (datatype && (cls || nodeKind === `${NS.sh}IRI` || nodeKind === `${NS.sh}BlankNodeOrIRI`)) {
      errors.push({ path: at('datatype'), message: `${i + 1} 番目の項目: データ型とリンク（IRI / sh:class）は同時に指定できません` });
    }

    const minCount = intOrNull(p.minCount);
    const maxCount = intOrNull(p.maxCount);
    if (minCount === 'invalid') errors.push({ path: at('minCount'), message: `${i + 1} 番目の項目: minCount は 0 以上の整数です` });
    if (maxCount === 'invalid') errors.push({ path: at('maxCount'), message: `${i + 1} 番目の項目: maxCount は 0 以上の整数です` });
    if (typeof minCount === 'number' && typeof maxCount === 'number' && minCount > maxCount) {
      errors.push({ path: at('minCount'), message: `${i + 1} 番目の項目: minCount (${minCount}) が maxCount (${maxCount}) を超えています` });
    }
    const order = intOrNull(p.order);
    if (order === 'invalid') errors.push({ path: at('order'), message: `${i + 1} 番目の項目: order は 0 以上の整数です` });

    let options: string[] | null | undefined;
    if (Array.isArray(p.in)) {
      if (p.in.some((v) => typeof v !== 'string')) errors.push({ path: at('in'), message: `${i + 1} 番目の項目: 選択肢は文字列の配列で指定してください` });
      options = [...new Set((p.in as unknown[]).filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean))];
    } else if (p.in === null) options = null;
    else if (p.in !== undefined) errors.push({ path: at('in'), message: `${i + 1} 番目の項目: 選択肢（in）は配列で指定してください` });
    if (valueKind === 'choice' && !options?.length) {
      errors.push({ path: at('in'), message: `${i + 1} 番目の項目: 選択肢を 1 つ以上入れてください` });
    }
    // undefined = keep what is stored (older clients do not send it).
    let singleLine: boolean | null | undefined = fromKind ? fromKind.singleLine : undefined;
    if (typeof p.singleLine === 'boolean' || p.singleLine === null) singleLine = p.singleLine;

    let uri = str(p.uri);
    if (uri && seenUris.has(uri)) uri = null; // a duplicated row: treat the second one as new
    if (uri) seenUris.add(uri);

    properties.push({
      uri,
      path: path ?? '',
      name,
      description: str(p.description),
      datatype,
      nodeKind,
      class: cls,
      minCount: typeof minCount === 'number' ? minCount : null,
      maxCount: typeof maxCount === 'number' ? maxCount : null,
      order: typeof order === 'number' ? order : null,
      ...(options !== undefined ? { in: options } : {}),
      ...(singleLine !== undefined ? { singleLine } : {}),
    });
  });

  if (errors.length) return { ok: false, errors };

  // Array position decides order unless an explicit order is given; saved as 0..n-1.
  const ordered = properties
    .map((p, i) => ({ p, key: p.order ?? i, i }))
    .sort((a, b) => a.key - b.key || a.i - b.i)
    .map(({ p }, i) => ({ ...p, order: i }));

  return {
    ok: true,
    value: { label: label!, targetClass, description: str(b.description), properties: ordered },
  };
}
