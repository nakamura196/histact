/**
 * Bibliographic records from a DOI or an ISBN — the shared shape and the
 * mapping onto record fields (docs/design/architecture.md「書誌情報の自動入力」).
 *
 * Client-safe: no server imports. The lookups themselves are in ./lookup (server).
 */
import { NS } from '@/lib/rdf/terms';

export type BibKind = 'article' | 'book' | 'chapter' | 'dataset' | 'software' | 'report' | 'other';

/** Where the record came from (shown on screen as 「〇〇から取得」). */
export type BibSource = 'crossref' | 'datacite' | 'jalc' | 'ndl' | 'openlibrary' | 'doi';

/**
 * One bibliographic record in a common shape. Every field is optional except
 * `title`: what is missing upstream is left out, never guessed.
 */
export type Bibliography = {
  identifier: { type: 'doi' | 'isbn'; value: string };
  source: BibSource;
  kind: BibKind;
  title: string;
  /** Reading of the title in hiragana (from the NDL catalogue only). */
  titleReading?: string;
  /** Names as written in the catalogue (「佐口 卓」「Kucsko, G.」), in order. */
  authors: string[];
  /** Date as written for the date field: YYYY, YYYY-MM or YYYY-MM-DD. */
  issued?: string;
  /** Journal, or the book that contains a chapter. */
  containerTitle?: string;
  publisher?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  /** https://doi.org/… */
  doiUrl?: string;
  isbn?: string;
  /** Landing page (only when it is not the DOI itself). */
  url?: string;
  /** Version of a dataset or software. */
  version?: string;
  language?: string;
};

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

export type ParsedIdentifier = { type: 'doi'; value: string } | { type: 'isbn'; value: string };

const DOI_RE = /^10\.\d{4,9}\/\S+$/;

/** DOI in any usual form (doi:…, https://doi.org/…, 10.…), lower-cased prefix kept as is. */
export function parseDoi(input: string): string | null {
  let s = input.trim().normalize('NFKC');
  s = s.replace(/^(https?:\/\/)?(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
  try {
    s = decodeURIComponent(s);
  } catch {
    /* keep as typed */
  }
  return DOI_RE.test(s) ? s : null;
}

function isbn13Check(d: string): boolean {
  const sum = [...d].reduce((acc, c, i) => acc + Number(c) * (i % 2 ? 3 : 1), 0);
  return sum % 10 === 0;
}

function isbn10Check(d: string): boolean {
  const sum = [...d].reduce((acc, c, i) => acc + (c === 'X' ? 10 : Number(c)) * (10 - i), 0);
  return sum % 11 === 0;
}

/** ISBN-10 or ISBN-13 (hyphens and spaces allowed) → ISBN-13 digits, or null if the check digit is wrong. */
export function parseIsbn(input: string): string | null {
  const s = input.trim().normalize('NFKC').replace(/^isbn[:\s]*/i, '').replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{13}$/.test(s)) return (s.startsWith('978') || s.startsWith('979')) && isbn13Check(s) ? s : null;
  if (/^\d{9}[\dX]$/.test(s) && isbn10Check(s)) {
    const body = `978${s.slice(0, 9)}`;
    const sum = [...body].reduce((acc, c, i) => acc + Number(c) * (i % 2 ? 3 : 1), 0);
    return body + String((10 - (sum % 10)) % 10);
  }
  return null;
}

export function parseIdentifier(input: string): ParsedIdentifier | null {
  const doi = parseDoi(input);
  if (doi) return { type: 'doi', value: doi };
  const isbn = parseIsbn(input);
  if (isbn) return { type: 'isbn', value: isbn };
  return null;
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

const s = NS.schema;

/** Predicates the standard 「二次文献」 form uses for bibliographic data (schema.org). */
export const BIB_PREDICATES = {
  title: `${NS.rdfs}label`,
  titleReading: `${s}alternateName`,
  authors: `${s}author`,
  issued: `${s}datePublished`,
  containerTitle: `${s}isPartOf`,
  volume: `${s}volumeNumber`,
  issue: `${s}issueNumber`,
  pages: `${s}pagination`,
  publisher: `${s}publisher`,
  doiUrl: `${s}sameAs`,
  isbn: `${s}isbn`,
  url: `${s}url`,
  version: `${s}version`,
} as const;

export type BibField = keyof typeof BIB_PREDICATES;

/** Values to put into each predicate, in field order. Empty fields are left out. */
export function bibliographyValues(b: Bibliography): Array<{ field: BibField; predicate: string; values: string[] }> {
  const out: Array<{ field: BibField; predicate: string; values: string[] }> = [];
  for (const field of Object.keys(BIB_PREDICATES) as BibField[]) {
    const v = b[field];
    const values = (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x).trim()).filter(Boolean);
    if (values.length) out.push({ field, predicate: BIB_PREDICATES[field], values });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Small text helpers shared by the lookups (exported for tests)
// ---------------------------------------------------------------------------

const CJK = /[぀-ヿ㐀-鿿豈-﫿]/;

/**
 * A personal name as catalogues write it, tidied: lifespans dropped
 * (「佐口, 卓, 1923-2000」→「佐口 卓」), Japanese names without the comma.
 */
export function tidyName(name: string): string {
  let n = name.replace(/\s+/g, ' ').trim();
  n = n.replace(/,\s*(\d{3,4}\??-(\d{3,4}\??)?|\d{3,4}-?)$/, '').trim();
  n = n.replace(/\s*(著|編|訳|編著|監修|共著)$/, '').trim();
  if (CJK.test(n)) n = n.replace(/\s*,\s*/g, ' ');
  return n;
}

/** Katakana reading (NDL 「シガイセン ノ シャカイシ」) → hiragana without the word spaces. */
export function readingToHiragana(kana: string): string {
  return kana
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/\s+/g, '')
    .trim();
}

/** [[2013, 7, 31]] → 2013-07-31; [[1966]] → 1966. */
export function dateFromParts(parts: unknown): string | undefined {
  if (!Array.isArray(parts) || !Array.isArray(parts[0])) return undefined;
  const [y, m, d] = (parts[0] as unknown[]).map((x) => Number(x));
  if (!Number.isFinite(y) || !y) return undefined;
  const pad = (x: number) => String(x).padStart(2, '0');
  if (m && d) return `${y}-${pad(m)}-${pad(d)}`;
  if (m) return `${y}-${pad(m)}`;
  return String(y);
}
