/**
 * Looking up a DOI or an ISBN (server only).
 *
 * - DOI: ask doi.org which agency registered it. JaLC (Japan Link Center)
 *   records come from the JaLC REST API, which says what kind of thing it is
 *   (article / book / research data); doi.org's CSL JSON for JaLC has no type.
 *   Everything else (Crossref, DataCite = Zenodo etc.) comes from doi.org
 *   content negotiation as CSL JSON, the same shape for every agency.
 * - ISBN: NDL Search (OpenSearch) first — Japanese books, with readings.
 *   Open Library when NDL has nothing (books published abroad).
 *
 * Measured on 2026-11-01 (docs/design/architecture.md「書誌情報の自動入力」).
 */
import { dateFromParts, readingToHiragana, tidyName, type BibKind, type Bibliography, type ParsedIdentifier } from './index';

const TIMEOUT_MS = 8000;
const UA = 'HistAct/1.0 (+https://histact.ldas.jp)';

export class LookupError extends Error {
  constructor(
    public reason: 'not_found' | 'upstream',
    message: string
  ) {
    super(message);
  }
}

async function get(url: string, accept: string): Promise<Response> {
  try {
    return await fetch(url, {
      headers: { Accept: accept, 'User-Agent': UA },
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (e) {
    throw new LookupError('upstream', `${new URL(url).host}: ${(e as Error).message}`);
  }
}

async function getJson(url: string, accept = 'application/json'): Promise<unknown | null> {
  const res = await get(url, accept);
  if (res.status === 404) return null;
  if (!res.ok) throw new LookupError('upstream', `${new URL(url).host}: HTTP ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new LookupError('upstream', `${new URL(url).host}: not JSON`);
  }
}

const str = (v: unknown): string | undefined => {
  if (Array.isArray(v)) return str(v[0]);
  if (typeof v === 'number') return String(v);
  if (typeof v !== 'string') return undefined;
  const t = v.replace(/\s+/g, ' ').trim();
  return t && t !== 'null' ? t : undefined;
};

const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];

// ---------------------------------------------------------------------------
// DOI
// ---------------------------------------------------------------------------

export async function lookup(id: ParsedIdentifier): Promise<Bibliography> {
  return id.type === 'doi' ? lookupDoi(id.value) : lookupIsbn(id.value);
}

async function registrationAgency(doi: string): Promise<string | null> {
  const ra = (await getJson(`https://doi.org/doiRA/${encodeURI(doi)}`)) as Array<{ RA?: string; status?: string }> | null;
  return ra?.[0]?.RA ?? null;
}

export async function lookupDoi(doi: string): Promise<Bibliography> {
  const ra = await registrationAgency(doi);
  if (!ra) throw new LookupError('not_found', 'DOI not registered');
  if (ra === 'JaLC') {
    const jalc = await lookupJalc(doi).catch(() => null);
    if (jalc) return jalc;
  }
  const csl = (await getJson(`https://doi.org/${encodeURI(doi)}`, 'application/vnd.citationstyles.csl+json')) as Record<string, unknown> | null;
  if (!csl) throw new LookupError('not_found', 'no metadata for DOI');
  return fromCsl(doi, csl, ra === 'Crossref' ? 'crossref' : ra === 'DataCite' ? 'datacite' : ra === 'JaLC' ? 'jalc' : 'doi');
}

const CSL_KIND: Record<string, BibKind> = {
  'journal-article': 'article',
  'article-journal': 'article',
  'proceedings-article': 'article',
  'paper-conference': 'article',
  article: 'article',
  book: 'book',
  monograph: 'book',
  'edited-book': 'book',
  chapter: 'chapter',
  'book-chapter': 'chapter',
  dataset: 'dataset',
  software: 'software',
  report: 'report',
  thesis: 'report',
  dissertation: 'report',
};

type CslName = { family?: string; given?: string; literal?: string; name?: string };

function cslName(n: CslName): string {
  if (n.literal || n.name) return tidyName(n.literal ?? n.name!);
  const family = n.family?.trim() ?? '';
  const given = n.given?.trim() ?? '';
  if (!given) return tidyName(family);
  return /[぀-ヿ㐀-鿿]/.test(family + given) ? `${family} ${given}` : `${family}, ${given}`;
}

/** CSL JSON (doi.org content negotiation) → Bibliography. */
export function fromCsl(doi: string, csl: Record<string, unknown>, source: Bibliography['source']): Bibliography {
  const names = ((csl.author ?? csl.editor ?? []) as CslName[]).map(cslName);
  const publisher = str(csl.publisher);
  const container = str(csl['container-title']);
  const url = str(csl.URL);
  return {
    identifier: { type: 'doi', value: doi },
    source,
    kind: CSL_KIND[String(csl.type ?? '')] ?? 'other',
    title: str(csl.title) ?? doi,
    authors: uniq(names),
    issued: dateFromParts((csl.issued as { 'date-parts'?: unknown })?.['date-parts']) ?? dateFromParts((csl.published as { 'date-parts'?: unknown })?.['date-parts']),
    // DataCite repeats the repository as container-title (container "Zenodo", publisher "Zenodo").
    containerTitle: container && container !== publisher ? container : undefined,
    publisher,
    volume: str(csl.volume),
    issue: str(csl.issue),
    pages: str(csl.page),
    doiUrl: `https://doi.org/${doi}`,
    isbn: str(csl.ISBN)?.replace(/[\s-]/g, ''),
    url: url && !/doi\.org\//i.test(url) ? url : undefined,
    version: str(csl.version),
    language: str(csl.language),
  };
}

const JALC_KIND: Record<string, BibKind> = { JA: 'article', BK: 'book', RD: 'dataset', EL: 'other', GD: 'other' };

type JalcText = { lang?: string };
const pickLang = <T extends JalcText>(xs: T[] | undefined, lang = 'ja'): T | undefined => xs?.find((x) => x.lang === lang) ?? xs?.[0];

/** JaLC REST API (api.japanlinkcenter.org) → Bibliography. */
export async function lookupJalc(doi: string): Promise<Bibliography | null> {
  // The API wants the "/" of the DOI encoded twice (it redirects %2F to %252F).
  const body = (await getJson(`https://api.japanlinkcenter.org/dois/${encodeURIComponent(encodeURIComponent(doi))}`)) as { data?: Record<string, unknown> } | null;
  return body?.data ? fromJalc(doi, body.data) : null;
}

export function fromJalc(doi: string, d: Record<string, unknown>): Bibliography {
  type Name = JalcText & { last_name?: string; first_name?: string };
  const creators = (d.creator_list ?? []) as Array<{ names?: Name[] }>;
  // Japanese names are not always tagged: 情報処理学会論文誌 (10.20729/00232297)
  // gives them with no `lang` and the English ones with `lang: en`.
  const isJa = (n: Name) => n.lang === 'ja' || (!n.lang && /[぀-ヿ㐀-鿿]/.test(`${n.last_name ?? ''}${n.first_name ?? ''}`));
  const hasJa = creators.some((c) => c.names?.some(isJa));
  const authors = creators
    // A creator given only in English next to Japanese ones is the same person
    // (or body) again in the other language (JaLC 顔コレデータセット: 2 entries, 1 body).
    .filter((c) => !hasJa || c.names?.some((n) => n.lang === 'ja' || !n.lang))
    .map((c) => {
      const n = pickLang(c.names);
      return tidyName([str(n?.last_name), str(n?.first_name)].filter(Boolean).join(/[぀-ヿ㐀-鿿]/.test(`${n?.last_name ?? ''}${n?.first_name ?? ''}`) ? ' ' : ', '));
    });
  const pd = (d.publication_date ?? {}) as { publication_year?: string; publication_month?: string; publication_day?: string };
  const pad = (x?: string) => (x ? x.padStart(2, '0') : undefined);
  const issued = pd.publication_year ? [pd.publication_year, pad(pd.publication_month), pd.publication_month ? pad(pd.publication_day) : undefined].filter(Boolean).join('-') : undefined;
  const first = str(d.first_page);
  const last = str(d.last_page);
  const title = str(pickLang(d.title_list as Array<JalcText & { title?: string }>)?.title);
  const journal = str(pickLang(d.journal_title_name_list as Array<JalcText & { journal_title_name?: string }>)?.journal_title_name);
  const url = str(d.url);
  return {
    identifier: { type: 'doi', value: doi },
    source: 'jalc',
    kind: JALC_KIND[String(d.content_type ?? '')] ?? 'other',
    title: title ?? doi,
    authors: uniq(authors),
    issued,
    containerTitle: journal,
    publisher: str(pickLang(d.publisher_list as Array<JalcText & { publisher_name?: string }>)?.publisher_name),
    volume: str(d.volume),
    issue: str(d.issue),
    pages: first ? (last && last !== first ? `${first}-${last}` : first) : undefined,
    doiUrl: `https://doi.org/${doi}`,
    url: url && !/doi\.org\//i.test(url) ? url : undefined,
    language: str(d.content_language),
  };
}

// ---------------------------------------------------------------------------
// ISBN
// ---------------------------------------------------------------------------

export async function lookupIsbn(isbn: string): Promise<Bibliography> {
  // NDL answers in ~50 ms but now and then fails once (seen 2026-11-01); try twice
  // before falling back, since Open Library has Japanese books only in romaji.
  const tryNdl = () =>
    lookupNdl(isbn).catch((e) => {
      if (e instanceof LookupError) return undefined;
      throw e;
    });
  let ndl = await tryNdl();
  if (ndl === undefined) ndl = await tryNdl();
  if (ndl) return ndl;
  const ol = await lookupOpenLibrary(isbn);
  if (ol) return ol;
  throw new LookupError('not_found', 'ISBN not found');
}

const decodeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');

function xmlAll(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, 'g');
  return [...xml.matchAll(re)].map((m) => decodeXml(m[1]).trim()).filter(Boolean);
}

/** 「2020.5」「2020.05.10」「c2019」 → 2020-05 etc. */
export function ndlDate(s: string | undefined): string | undefined {
  const m = s?.match(/(\d{4})(?:[.\-/](\d{1,2}))?(?:[.\-/](\d{1,2}))?/);
  if (!m) return undefined;
  return [m[1], m[2]?.padStart(2, '0'), m[2] && m[3] ? m[3].padStart(2, '0') : undefined].filter(Boolean).join('-');
}

/** NDL Search OpenSearch (RSS). Only the first item is used. */
export async function lookupNdl(isbn: string): Promise<Bibliography | null> {
  const res = await get(`https://ndlsearch.ndl.go.jp/api/opensearch?isbn=${isbn}&cnt=1`, 'application/rss+xml, application/xml');
  if (!res.ok) throw new LookupError('upstream', `ndlsearch.ndl.go.jp: HTTP ${res.status}`);
  const xml = await res.text();
  const item = xml.match(/<item>([\s\S]*?)<\/item>/)?.[1];
  return item ? fromNdlItem(isbn, item) : null;
}

export function fromNdlItem(isbn: string, item: string): Bibliography | null {
  const title = xmlAll(item, 'dc:title')[0];
  if (!title) return null;
  const reading = xmlAll(item, 'dcndl:titleTranscription')[0];
  const series = xmlAll(item, 'dcndl:seriesTitle')[0];
  const link = xmlAll(item, 'link')[0];
  return {
    identifier: { type: 'isbn', value: isbn },
    source: 'ndl',
    kind: 'book',
    title,
    // Reading of the main title only (「シガイセン ノ シャカイシ : ミエザル …」→ しがいせんのしゃかいし).
    titleReading: reading ? readingToHiragana(reading.split(/\s+:\s+/)[0]) : undefined,
    authors: uniq(xmlAll(item, 'dc:creator').map(tidyName)),
    issued: ndlDate(xmlAll(item, 'dcterms:issued')[0] ?? xmlAll(item, 'dc:date')[0]),
    // A series (岩波新書 新赤版 ; 1835) is where the book sits, like a journal for an article.
    containerTitle: series,
    publisher: xmlAll(item, 'dc:publisher')[0],
    pages: xmlAll(item, 'dc:extent')[0],
    isbn,
    url: link,
    language: xmlAll(item, 'dc:language')[0],
  };
}

/** Open Library Books API (books published outside Japan). */
export async function lookupOpenLibrary(isbn: string): Promise<Bibliography | null> {
  const body = (await getJson(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`)) as Record<string, Record<string, unknown>> | null;
  const b = body?.[`ISBN:${isbn}`];
  if (!b) return null;
  const subtitle = str(b.subtitle);
  return {
    identifier: { type: 'isbn', value: isbn },
    source: 'openlibrary',
    kind: 'book',
    title: [str(b.title), subtitle].filter(Boolean).join(': ') || isbn,
    authors: uniq(((b.authors ?? []) as Array<{ name?: string }>).map((a) => tidyName(a.name ?? ''))),
    issued: ndlDate(str(b.publish_date)),
    publisher: str(((b.publishers ?? []) as Array<{ name?: string }>)[0]?.name),
    pages: b.number_of_pages ? `${b.number_of_pages}p` : str(b.pagination),
    isbn,
    url: str(b.url),
  };
}
