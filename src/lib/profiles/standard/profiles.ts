/**
 * 標準の入力項目 — the profile set installed by
 * POST /api/projects/{id}/profiles/install-standard.
 *
 * Every field names a template from ./fields (so the predicate and 「入れるもの」
 * come from one table). Target classes are ontology terms (TERM, src/lib/ontology),
 * so a class removed from HisRePO.ttl is a type error here. Client-safe: no server imports.
 */
import { TERM } from '@/lib/ontology';
import { CLASS_TERMS, type Locale } from '@/lib/ui/glossary';
import { FIELD_TEMPLATES, kindShape, type FieldTemplate } from './fields';

type Named = { ja: string; en: string };
/** `name` / `description` override the template's (the same predicate reads differently on a kind of record). */
type FieldRef = { template: string; required?: boolean; name?: Named; description?: Named };
export type StandardProfile = { id: string; targetClass: string; fields: FieldRef[] };

const WORK_FIELDS: FieldRef[] = [
  { template: 'label', required: true },
  { template: 'description' },
  { template: 'startedAtTime' },
  { template: 'endedAtTime' },
  { template: 'atLocation' },
  { template: 'wasAssociatedWith' },
  { template: 'used' },
  { template: 'generated' },
];
/**
 * Work that may be done with data, scripts and software as well as by reading
 * (翻刻・取り出し・解釈・まとめ上げ). Inputs stay prov:used and software stays
 * prov:wasAssociatedWith, so one field each; the kind of the linked record tells
 * a dataset from a script (docs/design/architecture.md §4「デジタル・ヒストリーの研究過程」).
 */
const WITH_METHOD: FieldRef[] = [
  ...WORK_FIELDS.map((f): FieldRef => {
    if (f.template === 'used') {
      return { ...f, name: { ja: '使った史料・データ', en: 'Sources & data used' },
        description: { ja: '史料のほか、データセットや分析に使ったスクリプトもここで選びます', en: 'Sources, and also datasets and the scripts used in the analysis' } };
    }
    if (f.template === 'wasAssociatedWith') {
      return { ...f, name: { ja: '関わった人・ソフトウェア', en: 'People & software involved' },
        description: { ja: '人のほか、使ったソフトウェアや AI モデル（Gephi、NetworkX、生成 AI など）もここで選びます', en: 'People, and also the software or AI models used (Gephi, NetworkX, generative AI, …)' } };
    }
    if (f.template === 'generated') {
      return { ...f, description: { ja: '知見のほか、できた図やデータセットもここで選びます', en: 'Findings, and also the figures or datasets produced' } };
    }
    return f;
  }),
  { template: 'appliedMethod' },
  { template: 'appliedAlgorithm' },
  { template: 'citing' },
];

export const STANDARD_PROFILES: StandardProfile[] = [
  {
    id: 'primary-source',
    targetClass: TERM.hisrepo.PrimarySource,
    fields: [
      { template: 'label', required: true },
      { template: 'alternateName' },
      { template: 'holdingArchive' },
      { template: 'dateCreated' },
      { template: 'isPartOf' },
      { template: 'identifier' },
      { template: 'description' },
    ],
  },
  {
    id: 'person',
    targetClass: TERM.prov.Person,
    fields: [
      { template: 'label', required: true, name: { ja: '名前', en: 'Name' } },
      { template: 'alternateName' },
      { template: 'affiliation' },
      { template: 'description' },
    ],
  },
  {
    id: 'place',
    targetClass: TERM.prov.Location,
    fields: [
      { template: 'label', required: true, name: { ja: '名前', en: 'Name' } },
      { template: 'alternateName' },
      { template: 'address' },
      { template: 'description' },
    ],
  },
  {
    id: 'historical-knowledge',
    targetClass: TERM.hisrepo.HistoricalKnowledge,
    fields: [
      { template: 'label', required: true, name: { ja: '知見の内容', en: 'Finding' } },
      { template: 'wasDerivedFrom' },
      { template: 'wasGeneratedBy' },
      { template: 'description' },
      // How the finding stands to the works it argues with (CiTO).
      { template: 'supports' },
      { template: 'qualifies' },
      { template: 'disputes' },
    ],
  },
  {
    // 二次文献: DOI / ISBN fill these on screen (src/lib/bibliography); without one they are typed in.
    id: 'secondary-source',
    targetClass: TERM.hisrepo.SecondarySource,
    fields: [
      { template: 'label', required: true },
      { template: 'alternateName' },
      { template: 'author' },
      { template: 'datePublished' },
      { template: 'publishedIn' },
      { template: 'volumeNumber' },
      { template: 'issueNumber' },
      { template: 'pagination' },
      { template: 'publisher' },
      { template: 'doi' },
      { template: 'isbn' },
      { template: 'url' },
      { template: 'description' },
    ],
  },
  // Digital history: data, scripts, software / AI models, figures.
  {
    id: 'dataset',
    targetClass: TERM.schema.Dataset,
    fields: [
      { template: 'label', required: true, name: { ja: '名前', en: 'Name' } },
      { template: 'description', description: { ja: '何を、どの史料から、どういう単位で作ったデータか', en: 'What the data holds, from which sources, and in what units' } },
      { template: 'wasDerivedFrom', name: { ja: '元になった史料・データ', en: 'Built from' } },
      { template: 'version' },
      { template: 'wasAttributedTo' },
      { template: 'url' },
    ],
  },
  {
    id: 'script',
    targetClass: TERM.schema.SoftwareSourceCode,
    fields: [
      { template: 'label', required: true, name: { ja: '名前', en: 'Name' }, description: { ja: '例: build_network.py', en: 'e.g. build_network.py' } },
      { template: 'description', description: { ja: 'このスクリプトが何をするか', en: 'What the script does' } },
      { template: 'codeRepository' },
      { template: 'version' },
      { template: 'programmingLanguage' },
      { template: 'runtimePlatform' },
      { template: 'wasAttributedTo' },
    ],
  },
  {
    id: 'software',
    targetClass: TERM.prov.SoftwareAgent,
    fields: [
      { template: 'label', required: true, name: { ja: '名前', en: 'Name' }, description: { ja: '例: Gephi、NetworkX、生成 AI のモデル名', en: 'e.g. Gephi, NetworkX, the name of a generative AI model' } },
      { template: 'softwareVersion' },
      { template: 'description', description: { ja: '提供元。生成 AI なら、クラウドのサービスか手元で動かしたかも', en: 'Who provides it. For generative AI, also whether it ran as a cloud service or locally' } },
      { template: 'url' },
    ],
  },
  {
    id: 'figure',
    targetClass: TERM.schema.ImageObject,
    fields: [
      { template: 'label', required: true, name: { ja: '名前', en: 'Name' } },
      { template: 'description', description: { ja: '何を表した図か（点と線が何か、色や大きさの意味）。画像は記録を保存したあと「添付ファイル」から付けます', en: 'What the figure shows (what nodes and edges are, what colour and size mean). Attach the image from “Attached files” after saving' } },
      { template: 'wasGeneratedBy' },
      { template: 'wasDerivedFrom', name: { ja: '元になったデータ', en: 'Made from' } },
    ],
  },
  // 問いを立てるときに参照した先行研究 (hisrepo:citing, 2026-10-14 の打ち合わせ).
  { id: 'problematizing', targetClass: TERM.hisrepo.Problematizing, fields: [...WORK_FIELDS, { template: 'citing' }] },
  { id: 'collecting', targetClass: TERM.hisrepo.Collecting, fields: WORK_FIELDS },
  { id: 'source-editing', targetClass: TERM.hisrepo.SourceEditing, fields: WITH_METHOD },
  { id: 'extracting', targetClass: TERM.hisrepo.Extracting, fields: WITH_METHOD },
  { id: 'interpreting', targetClass: TERM.hisrepo.Interpreting, fields: WITH_METHOD },
  { id: 'colligating', targetClass: TERM.hisrepo.Colligating, fields: WITH_METHOD },
  { id: 'narrating', targetClass: TERM.hisrepo.Narrating, fields: [...WORK_FIELDS, { template: 'citing' }] },
];

/** Description stored on installed standard profiles (stored in the install language; shown translated). */
export const STANDARD_DESCRIPTION = { ja: '標準の入力項目（HistAct が用意したもの）', en: 'Standard fields provided by HistAct' } as const;

/** A stored description on screen: the standard one in the page language, anything else as written. */
export function profileDescriptionText(description: string | null | undefined, locale: Locale): string | null {
  if (!description) return null;
  return description === STANDARD_DESCRIPTION.ja || description === STANDARD_DESCRIPTION.en ? STANDARD_DESCRIPTION[locale] : description;
}

const byId = new Map<string, FieldTemplate>(FIELD_TEMPLATES.map((t) => [t.id, t]));

/** ProfileInput-shaped body (as accepted by POST /profiles) for one standard profile. */
export function standardProfileInput(sp: StandardProfile, locale: Locale = 'ja') {
  const cls = CLASS_TERMS[sp.targetClass];
  return {
    label: cls ? cls[locale] : sp.id,
    targetClass: sp.targetClass,
    description: STANDARD_DESCRIPTION[locale],
    properties: sp.fields.map((f, order) => {
      const t = byId.get(f.template);
      if (!t?.path) throw new Error(`standard profile ${sp.id}: template ${f.template} has no predicate`);
      const shape = kindShape(t.kind);
      return {
        path: t.path,
        name: (f.name ?? t.name)[locale],
        ...(f.description ?? t.description ? { description: (f.description ?? t.description)![locale] } : {}),
        datatype: shape.datatype,
        nodeKind: shape.nodeKind,
        class: shape.class,
        singleLine: shape.singleLine,
        minCount: f.required ? 1 : null,
        maxCount: t.multiple ? null : 1,
        order,
      };
    }),
  };
}
