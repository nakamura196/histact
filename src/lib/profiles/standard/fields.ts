/**
 * 「入れるもの」(value kinds) and 項目テンプレート for the profile editor.
 *
 * Researchers choose only a field name and what goes into it; the SHACL
 * details (sh:path, sh:datatype, sh:nodeKind, sh:class, sh:in) follow from
 * here. The server uses the same tables to fill in predicates that were not
 * given (see resolvePaths() in src/lib/store/profiles.ts).
 *
 * Client-safe: no server imports.
 */
import { NS, localName } from '@/lib/rdf/terms';
import { PREDICATE_TERMS, type Locale } from '@/lib/ui/glossary';
import { TERM, classesOfEntityGroup, classesOfKind } from '@/lib/ontology';

const xsd = NS.xsd;

/** DASH vocabulary: `dash:singleLine false` marks a multi-line text field. */
export const DASH_SINGLE_LINE = 'http://datashapes.org/dash#singleLine';
export const SH_IRI = `${NS.sh}IRI`;

export type ValueKind = 'text' | 'longText' | 'date' | 'agent' | 'source' | 'place' | 'work' | 'number' | 'boolean' | 'choice' | 'url';
/** `other`: a shape this table cannot express (kept as is; shown only in 詳しい設定). */
export type ShapeKind = ValueKind | 'other';

export type KindShape = {
  datatype: string | null;
  nodeKind: string | null;
  class: string | null;
  singleLine: boolean | null;
};

type Named = { ja: string; en: string };

/** Example text for 「入力するときの説明」, per kind (N-14): what a description for such a field could say. */
export const DESCRIPTION_EXAMPLES: Record<ValueKind, Named> = {
  text: { ja: '例: 表紙に書かれたとおりに写す', en: 'e.g. Copy it as written on the cover' },
  longText: { ja: '例: 史料の内容を 2〜3 行でまとめる', en: 'e.g. Summarize the content in two or three lines' },
  date: { ja: '例: 表紙の年紀を書く（天保5年、1834年頃など）', en: 'e.g. Write the date on the cover (1834, c. 1834)' },
  agent: { ja: '例: 調査に同行した人を選ぶ', en: 'e.g. Choose who went on the survey' },
  source: { ja: '例: この作業で読んだ史料を選ぶ', en: 'e.g. Choose the sources read in this work' },
  place: { ja: '例: 原本を所蔵している機関を選ぶ', en: 'e.g. Choose the institution that holds the original' },
  work: { ja: '例: この成果が生まれた作業を選ぶ', en: 'e.g. Choose the work this came out of' },
  number: { ja: '例: 帳面に記された戸数を数字で入れる', en: 'e.g. Enter the number of households in the register' },
  boolean: { ja: '例: 翻刻が済んでいれば「はい」', en: 'e.g. “Yes” if it has been transcribed' },
  choice: { ja: '例: 史料の状態にいちばん近いものを選ぶ', en: 'e.g. Choose the closest condition of the source' },
  url: { ja: '例: スクリプトを置いている場所の URL を貼る', en: 'e.g. Paste the URL where the script is kept' },
};

export const VALUE_KINDS: Array<{ id: ValueKind; name: Named; hint: Named; shape: KindShape }> = [
  { id: 'text', name: { ja: '文章（1 行）', en: 'Text (one line)' }, hint: { ja: '名前、番号など短いもの', en: 'Short text such as names or numbers' }, shape: { datatype: `${xsd}string`, nodeKind: null, class: null, singleLine: null } },
  { id: 'longText', name: { ja: '長い文章', en: 'Long text' }, hint: { ja: '説明、メモなど何行にもなるもの', en: 'Descriptions and notes' }, shape: { datatype: `${xsd}string`, nodeKind: null, class: null, singleLine: false } },
  { id: 'date', name: { ja: '日付', en: 'Date' }, hint: { ja: '天保5年、1834年頃、2026-09-10 など', en: 'e.g. 1834, c. 1834, 2026-09-10' }, shape: { datatype: `${xsd}date`, nodeKind: null, class: null, singleLine: null } },
  { id: 'agent', name: { ja: '人・組織', en: 'Person / organization' }, hint: { ja: '登録した人・組織から選ぶ', en: 'Pick a registered person or organization' }, shape: { datatype: null, nodeKind: SH_IRI, class: TERM.prov.Agent, singleLine: null } },
  { id: 'source', name: { ja: '史料・成果物', en: 'Source / output' }, hint: { ja: '登録した史料・成果物から選ぶ', en: 'Pick a registered source or output' }, shape: { datatype: null, nodeKind: SH_IRI, class: TERM.prov.Entity, singleLine: null } },
  { id: 'place', name: { ja: '場所・所蔵機関', en: 'Place / institution' }, hint: { ja: '登録した場所・所蔵機関から選ぶ', en: 'Pick a registered place or institution' }, shape: { datatype: null, nodeKind: SH_IRI, class: TERM.prov.Location, singleLine: null } },
  { id: 'work', name: { ja: '作業の記録', en: 'Work record' }, hint: { ja: '登録した作業の記録から選ぶ', en: 'Pick a recorded piece of work' }, shape: { datatype: null, nodeKind: SH_IRI, class: TERM.prov.Activity, singleLine: null } },
  { id: 'number', name: { ja: '数', en: 'Number' }, hint: { ja: '戸数、枚数など', en: 'Counts, sheets, etc.' }, shape: { datatype: `${xsd}decimal`, nodeKind: null, class: null, singleLine: null } },
  { id: 'boolean', name: { ja: 'はい・いいえ', en: 'Yes / no' }, hint: { ja: '翻刻の有無など', en: 'e.g. transcribed or not' }, shape: { datatype: `${xsd}boolean`, nodeKind: null, class: null, singleLine: null } },
  { id: 'choice', name: { ja: '選択肢から選ぶ', en: 'Choose from a list' }, hint: { ja: '決まった言葉から 1 つ選ぶ', en: 'Pick one of fixed words' }, shape: { datatype: `${xsd}string`, nodeKind: null, class: null, singleLine: null } },
  { id: 'url', name: { ja: 'URL（ウェブのアドレス）', en: 'URL (web address)' }, hint: { ja: 'https:// で始まるアドレス', en: 'An address starting with https://' }, shape: { datatype: `${xsd}anyURI`, nodeKind: null, class: null, singleLine: null } },
];

export const VALUE_KIND_IDS = VALUE_KINDS.map((k) => k.id);
export const isValueKind = (v: unknown): v is ValueKind => typeof v === 'string' && (VALUE_KIND_IDS as string[]).includes(v);

export function kindShape(kind: ValueKind): KindShape {
  return VALUE_KINDS.find((k) => k.id === kind)!.shape;
}

export function kindName(kind: ShapeKind, locale: Locale = 'ja'): string {
  if (kind === 'other') return locale === 'ja' ? 'その他（詳しい設定で指定）' : 'Other (see advanced settings)';
  return VALUE_KINDS.find((k) => k.id === kind)!.name[locale];
}

/** Class groups from the ontology (src/lib/ontology): kinds, and histact:entityGroup "place". */
const AGENT_CLASSES = new Set(classesOfKind('agent'));
const PLACE_CLASSES = new Set(classesOfEntityGroup('place'));
const WORK_CLASSES = new Set(classesOfKind('activity'));
const NUMBER_TYPES = new Set(['integer', 'int', 'long', 'short', 'decimal', 'double', 'float', 'nonNegativeInteger', 'positiveInteger'].map((t) => xsd + t));
const DATE_TYPES = new Set(['date', 'dateTime', 'dateTimeStamp', 'gYear', 'gYearMonth'].map((t) => xsd + t));
const LONG_TEXT = /(description|comment|body|note|abstract|content|summary|text|memo)$/i;

/** Well-known link predicates whose kind is clear even without sh:class. */
const LINK_KIND_BY_PATH: Record<string, ValueKind> = {
  [`${NS.prov}atLocation`]: 'place',
  [`${NS.schema}holdingArchive`]: 'place',
  [`${NS.schema}location`]: 'place',
  [`${NS.prov}wasAssociatedWith`]: 'agent',
  [`${NS.prov}wasAttributedTo`]: 'agent',
  [`${NS.prov}wasGeneratedBy`]: 'work',
  [`${NS.prov}wasInformedBy`]: 'work',
};

export type ShapeLike = {
  path?: string | null;
  datatype?: string | null;
  nodeKind?: string | null;
  class?: string | null;
  in?: string[] | null;
  singleLine?: boolean | null;
};

/** Which 「入れるもの」 an existing property shape corresponds to. */
export function kindOfShape(shape: ShapeLike): ShapeKind {
  if (shape.in?.length) return 'choice';
  if (shape.nodeKind === SH_IRI || shape.class) {
    if (shape.class) {
      if (AGENT_CLASSES.has(shape.class)) return 'agent';
      if (PLACE_CLASSES.has(shape.class)) return 'place';
      if (WORK_CLASSES.has(shape.class)) return 'work';
      return 'source';
    }
    return (shape.path && LINK_KIND_BY_PATH[shape.path]) || 'source';
  }
  const dt = shape.datatype;
  if (!dt) return 'other';
  if (dt === `${xsd}boolean`) return 'boolean';
  if (dt === `${xsd}anyURI`) return 'url';
  if (NUMBER_TYPES.has(dt)) return 'number';
  if (DATE_TYPES.has(dt)) return 'date';
  if (dt === `${xsd}string`) {
    if (shape.singleLine === false || (shape.path && LONG_TEXT.test(localName(shape.path)))) return 'longText';
    return 'text';
  }
  return 'other';
}

// ---------------------------------------------------------------------------
// 項目テンプレート
// ---------------------------------------------------------------------------

export type FieldTemplate = {
  id: string;
  /** null: no well-known predicate; a project term is minted from the name. */
  path: string | null;
  name: Named;
  /** Other names researchers type for the same thing (matched on save). */
  synonyms?: string[];
  kind: ValueKind;
  multiple?: boolean;
  /** Shown first in the editor: typical fields of historical research. */
  history?: boolean;
  /** 「入力するときの説明」 given to the field when a standard profile uses this template. */
  description?: Named;
};

const TEMPLATE_TABLE: FieldTemplate[] = [
  { id: 'holdingArchive', path: TERM.schema.holdingArchive, name: { ja: '所蔵機関', en: 'Holding institution' }, synonyms: ['所蔵', '所蔵先', '所蔵者', '所蔵館', 'holding', 'held by'], kind: 'place', history: true },
  { id: 'dateCreated', path: TERM.schema.dateCreated, name: { ja: '成立年代', en: 'Date of the source' }, synonyms: ['年代', '成立年', '作成年代', '史料の年代', '年紀'], kind: 'date', history: true },
  { id: 'identifier', path: TERM.schema.identifier, name: { ja: '請求記号・番号', en: 'Call number / identifier' }, synonyms: ['請求記号', '請求番号', '資料番号', '史料番号', '整理番号', 'call number'], kind: 'text', history: true },
  { id: 'isPartOf', path: TERM.dcterms.isPartOf, name: { ja: '史料群', en: 'Collection' }, synonyms: ['文書群', '所属する史料群', '家文書', 'collection'], kind: 'source', history: true },
  { id: 'transcribed', path: null, name: { ja: '翻刻の有無', en: 'Transcribed' }, synonyms: ['翻刻', '翻刻済み', '翻刻あり'], kind: 'boolean', history: true },
  { id: 'used', path: TERM.prov.used, name: { ja: '使った史料', en: 'Sources used' }, synonyms: ['使用した資料', '利用した史料', '参照史料', '使った資料'], kind: 'source', multiple: true, history: true },
  { id: 'wasAssociatedWith', path: TERM.prov.wasAssociatedWith, name: { ja: '関わった人', en: 'People involved' }, synonyms: ['担当者', '同行者', '参加者', '調査者'], kind: 'agent', multiple: true, history: true },
  { id: 'atLocation', path: TERM.prov.atLocation, name: { ja: '場所・所蔵機関', en: 'Place / institution' }, synonyms: ['場所', '調査場所', '調査地', 'place', 'location'], kind: 'place', history: true },
  { id: 'appliedMethod', path: TERM.hisrepo.appliedMethod, name: { ja: '方法', en: 'Method' }, synonyms: ['手法', '調査方法', 'method'], kind: 'longText', history: true },
  { id: 'appliedAlgorithm', path: TERM.hisrepo.appliedAlgorithm, name: { ja: '条件・パラメータ', en: 'Algorithm & parameters' }, synonyms: ['パラメータ', 'パラメーター', '条件', '設定', 'アルゴリズム', 'プロンプト', 'parameters', 'algorithm'], kind: 'longText', history: true,
    description: { ja: '例: Louvain 法（resolution=1.0、seed=42）。生成 AI なら、プロンプトの要点と温度などの設定。長いプロンプトはファイルにして添付します', en: 'e.g. Louvain method (resolution=1.0, seed=42). For generative AI, the gist of the prompt and settings such as temperature. Attach long prompts as a file' } },

  { id: 'label', path: TERM.rdfs.label, name: { ja: 'タイトル', en: 'Title' }, synonyms: ['題名', '名前', '名称', 'title', 'name'], kind: 'text' },
  { id: 'description', path: TERM.schema.description, name: { ja: '説明', en: 'Description' }, synonyms: ['概要', 'メモ', '備考', 'description'], kind: 'longText' },
  { id: 'startedAtTime', path: TERM.prov.startedAtTime, name: { ja: '開始日', en: 'Start date' }, synonyms: ['開始日時', '始めた日'], kind: 'date' },
  { id: 'endedAtTime', path: TERM.prov.endedAtTime, name: { ja: '終了日', en: 'End date' }, synonyms: ['終了日時', '終えた日'], kind: 'date' },
  { id: 'generated', path: TERM.prov.generated, name: { ja: 'できた成果', en: 'Outputs' }, synonyms: ['成果', '生成したもの', '作ったもの'], kind: 'source', multiple: true },
  { id: 'wasDerivedFrom', path: TERM.prov.wasDerivedFrom, name: { ja: '根拠・元になったもの', en: 'Based on' }, synonyms: ['根拠', '根拠史料', '典拠', '元になったもの'], kind: 'source', multiple: true },
  { id: 'wasGeneratedBy', path: TERM.prov.wasGeneratedBy, name: { ja: 'どの作業から生まれたか', en: 'Produced by' }, synonyms: ['生成元', '元になった作業'], kind: 'work' },
  { id: 'alternateName', path: TERM.schema.alternateName, name: { ja: 'よみ', en: 'Reading' }, synonyms: ['読み', 'ふりがな', 'よみがな'], kind: 'text',
    description: { ja: '読みをひらがなで入れると、かなで検索したときに見つかります', en: 'Enter the reading in kana so that a search in kana finds this record' } },
  { id: 'affiliation', path: TERM.schema.affiliation, name: { ja: '所属', en: 'Affiliation' }, synonyms: ['所属機関'], kind: 'text' },
  { id: 'address', path: TERM.schema.address, name: { ja: '所在地', en: 'Address' }, synonyms: ['住所'], kind: 'text' },

  // Digital history (docs/design/architecture.md §4「デジタル・ヒストリーの研究過程」)
  { id: 'codeRepository', path: TERM.schema.codeRepository, name: { ja: '置き場所（URL）', en: 'Repository (URL)' }, synonyms: ['リポジトリ', 'GitHub', 'コードの場所', 'repository'], kind: 'url',
    description: { ja: 'GitHub や GakuNin RDM など、スクリプトを置いている場所の URL', en: 'URL where the script is kept (GitHub, GakuNin RDM, …)' } },
  { id: 'programmingLanguage', path: TERM.schema.programmingLanguage, name: { ja: '言語・環境', en: 'Language / environment' }, synonyms: ['プログラミング言語', '言語', '実行環境'], kind: 'text',
    description: { ja: '例: Python 3.12（NetworkX 3.3、pandas 2.2）', en: 'e.g. Python 3.12 (NetworkX 3.3, pandas 2.2)' } },
  { id: 'runtimePlatform', path: TERM.schema.runtimePlatform, name: { ja: '実行環境', en: 'Runtime platform' }, synonyms: ['Colab', 'Google Colab', 'Jupyter', '計算環境', 'runtime'], kind: 'text',
    description: { ja: '例: Google Colab、GakuNin RDM の Jupyter、手元の PC。ノートブックなら、その URL を「置き場所」に', en: 'e.g. Google Colab, Jupyter on GakuNin RDM, a local PC. For a notebook, put its URL in "Repository"' } },
  { id: 'version', path: TERM.schema.version, name: { ja: '版', en: 'Version' }, synonyms: ['バージョン', 'コミット', 'version', 'commit'], kind: 'text',
    description: { ja: '例: v0.3、コミット 4f2a9c1。後から同じものを取り出せる書き方で', en: 'e.g. v0.3, commit 4f2a9c1 — so the same one can be retrieved later' } },
  { id: 'softwareVersion', path: TERM.schema.softwareVersion, name: { ja: '版・モデルの識別子', en: 'Version / model identifier' }, synonyms: ['ソフトウェアの版', 'モデル名', 'モデルの版', 'モデルの識別子'], kind: 'text',
    description: { ja: '例: 3.3。生成 AI なら提供元が示すモデルの識別子（日付の入った名前など）', en: 'e.g. 3.3. For generative AI, the model identifier given by the provider (a dated name, etc.)' } },
  { id: 'url', path: TERM.schema.url, name: { ja: 'URL', en: 'URL' }, synonyms: ['ウェブページ', 'ホームページ', 'web'], kind: 'url' },
  // 二次文献の書誌情報 (docs/design/architecture.md「書誌情報の自動入力」). Names and titles stay text:
  // they are copied from the catalogue, not linked to person records.
  { id: 'author', path: TERM.schema.author, name: { ja: '著者・編者', en: 'Authors / editors' }, synonyms: ['著者', '編者', '執筆者', '著者名', 'author', 'authors', 'editor'], kind: 'text', multiple: true,
    description: { ja: '1 人ずつ。目録や論文に書かれた形で（例: 佐口 卓）', en: 'One per row, as written in the catalogue or the article' } },
  { id: 'datePublished', path: TERM.schema.datePublished, name: { ja: '発行年', en: 'Date published' }, synonyms: ['出版年', '刊行年', '発行日', '出版日', 'published'], kind: 'date' },
  { id: 'publishedIn', path: TERM.schema.isPartOf, name: { ja: '掲載誌・収録書', en: 'Published in' }, synonyms: ['掲載誌', '雑誌名', '収録書', '誌名', 'シリーズ', 'journal'], kind: 'text',
    description: { ja: '論文なら雑誌の名前、章なら本の名前、本ならシリーズ名', en: 'The journal of an article, the book of a chapter, or the series of a book' } },
  { id: 'volumeNumber', path: TERM.schema.volumeNumber, name: { ja: '巻', en: 'Volume' }, synonyms: ['巻号', 'volume', 'vol'], kind: 'text' },
  { id: 'issueNumber', path: TERM.schema.issueNumber, name: { ja: '号', en: 'Issue' }, synonyms: ['issue', 'no'], kind: 'text' },
  { id: 'pagination', path: TERM.schema.pagination, name: { ja: 'ページ', en: 'Pages' }, synonyms: ['頁', 'ページ数', 'pages', 'pp'], kind: 'text',
    description: { ja: '論文ならページの範囲（例: 54-58）、本なら総ページ数', en: 'Page range of an article (e.g. 54-58), or the number of pages of a book' } },
  { id: 'publisher', path: TERM.schema.publisher, name: { ja: '出版者', en: 'Publisher' }, synonyms: ['出版社', '発行者', '発行所', 'publisher'], kind: 'text' },
  { id: 'doi', path: TERM.schema.sameAs, name: { ja: 'DOI', en: 'DOI' }, synonyms: ['doi'], kind: 'url',
    description: { ja: 'https://doi.org/ で始まる形。上の「DOI・ISBN から入力」を使うと自動で入ります', en: 'In the form https://doi.org/…; filled in by “Fill in from a DOI or ISBN” above' } },
  { id: 'isbn', path: TERM.schema.isbn, name: { ja: 'ISBN', en: 'ISBN' }, synonyms: ['isbn'], kind: 'text' },
  { id: 'citing', path: TERM.hisrepo.citing, name: { ja: '引用した文献', en: 'Works cited' }, synonyms: ['参考文献', '先行研究', '参照した文献', '引用文献'], kind: 'source', multiple: true,
    description: { ja: 'この作業で参照した先行研究（二次文献の記録）を選びます', en: 'The earlier studies (secondary literature records) consulted in this work' } },
  // How a finding stands to earlier work (CiTO, 2026-12-09).
  { id: 'supports', path: TERM.cito.supports, name: { ja: '支持する先行研究', en: 'Supports' }, synonyms: ['支持', '裏付ける文献', 'supports'], kind: 'source', multiple: true,
    description: { ja: 'この知見が裏付ける先行研究（二次文献の記録）', en: 'Earlier studies (secondary literature records) that this finding supports' } },
  { id: 'qualifies', path: TERM.cito.qualifies, name: { ja: '条件を付ける先行研究', en: 'Qualifies' }, synonyms: ['限定', '修正する文献', 'qualifies'], kind: 'source', multiple: true,
    description: { ja: 'この知見が、当てはまる範囲を限ったり条件を付けたりする先行研究', en: 'Earlier studies whose claims this finding restricts or places conditions on' } },
  { id: 'disputes', path: TERM.cito.disputes, name: { ja: '異を唱える先行研究', en: 'Disputes' }, synonyms: ['反論', '批判する文献', 'disputes'], kind: 'source', multiple: true,
    description: { ja: 'この知見が異を唱える先行研究', en: 'Earlier studies whose claims this finding disputes' } },
  // Where a record was taken from, when it is reconstructed from a publication (dcterms:source + proposed hisrepo:sourceLocator).
  { id: 'recordSource', path: TERM.dcterms.source, name: { ja: 'この記録の出典', en: 'Source of this record' }, synonyms: ['記録の出典', '出典'], kind: 'source',
    description: { ja: '論文や報告書から記録を起こしたときに、その文献（二次文献の記録）を選びます', en: 'When this record is reconstructed from an article or report, choose that publication (a secondary literature record)' } },
  { id: 'sourceLocator', path: TERM.hisrepo.sourceLocator, name: { ja: '出典の箇所', en: 'Location in the source' }, synonyms: ['箇所', '該当箇所', 'locator'], kind: 'text',
    description: { ja: '例: 第3節、pp. 12–15、ノートブックのセル 104–111、図2', en: 'e.g. section 3, pp. 12–15, notebook cells 104–111, Figure 2' } },
  { id: 'wasAttributedTo', path: TERM.prov.wasAttributedTo, name: { ja: '作成者', en: 'Attributed to' }, synonyms: ['作った人', '作者'], kind: 'agent', multiple: true },
];

/**
 * 項目テンプレート. A template for a predicate the glossary names takes the glossary's
 * name, so the standard form settings, the Excel template and the detail page say
 * the same words (N-09).
 */
export const FIELD_TEMPLATES: FieldTemplate[] = TEMPLATE_TABLE.map((t) => {
  const term = t.path ? PREDICATE_TERMS[t.path] : undefined;
  return term ? { ...t, name: { ja: term.ja, en: term.en } } : t;
});

const norm = (v: string) => v.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

/** Template whose name (either language) or synonym equals `name`. */
export function matchTemplate(name: string | null | undefined): FieldTemplate | null {
  if (!name?.trim()) return null;
  const n = norm(name);
  return FIELD_TEMPLATES.find((t) => [t.name.ja, t.name.en, ...(t.synonyms ?? [])].some((x) => norm(x) === n)) ?? null;
}

export function templateByPath(path: string | null | undefined): FieldTemplate | null {
  return path ? FIELD_TEMPLATES.find((t) => t.path === path) ?? null : null;
}
