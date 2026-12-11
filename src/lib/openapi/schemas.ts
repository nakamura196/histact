/**
 * Shared component schemas. Path modules reference these; add new shared
 * shapes here only when more than one module needs them (module-specific
 * shapes can live in the module file).
 */
import { NS } from '@/lib/rdf/terms';
import { z } from './zod';

const H = NS.hisrepo;
export const EXAMPLE_PROJECT = 'zzexample';
export const EXAMPLE_RESOURCE_ID = '0b6a3c1e-5d7f-4a8e-9c21-3f4e5d6a7b8c';
export const EXAMPLE_GRAPH = `https://api.rdm.nii.ac.jp/v2/nodes/${EXAMPLE_PROJECT}/`;
export const EXAMPLE_RESOURCE_URI = `${EXAMPLE_GRAPH}activities/${EXAMPLE_RESOURCE_ID}`;
export const EXAMPLE_SOURCE_URI = `${EXAMPLE_GRAPH}entities/5e1d2c3b-4a59-4687-b7c8-d9e0f1a2b3c4`;

// ---------------------------------------------------------------------------
// RDF
// ---------------------------------------------------------------------------

export const RdfTerm = z
  .object({
    type: z.enum(['uri', 'bnode', 'literal']),
    value: z.string(),
    datatype: z.string().optional().openapi({ description: 'literal のみ。xsd:string は省略されます' }),
    'xml:lang': z.string().optional().openapi({ description: 'literal のみ。言語タグ' }),
  })
  .openapi('RdfTerm', {
    description: 'RDF の値 1 つ。SPARQL 1.1 JSON Results と同じ形です。',
    example: { type: 'literal', value: '資料調査' },
  });

export const Props = z.record(z.string(), z.array(RdfTerm)).openapi('Props', {
  description: '述語 IRI → 値の配列。rdf:type は含みません（Resource.types にあります）。',
  example: {
    [`${NS.rdfs}label`]: [{ type: 'literal', value: '東京大学史料編纂所での資料調査' }],
    [`${NS.prov}used`]: [{ type: 'uri', value: EXAMPLE_SOURCE_URI }],
    [`${NS.prov}startedAtTime`]: [
      { type: 'literal', value: '2026-09-01T10:00:00+09:00', datatype: `${NS.xsd}dateTime` },
    ],
  },
});

export const ExplicitValue = z
  .object({
    value: z.string(),
    type: z.enum(['uri', 'literal']).optional(),
    datatype: z.string().optional().openapi({ description: 'リテラルのデータ型 IRI（この形はそのまま保存されます）' }),
    lang: z.string().optional().openapi({ description: '言語タグ（例 en）' }),
  })
  .openapi('ExplicitValue', {
    description: '型を明示した値。日付の読み取りやプロファイルによる解釈をせず、そのまま保存します。',
    example: { value: '1834', type: 'literal', datatype: `${NS.xsd}gYear` },
  });

export const FieldValues = z.record(z.string(), z.array(z.union([z.string(), ExplicitValue]))).openapi('FieldValues', {
  description:
    '述語 IRI → 値の配列。値は文字列か ExplicitValue。送った述語だけが「配列ごと」置き換わり、送らなかった述語はそのまま残ります。' +
    '空配列 `[]` を送るとその述語を削除します。値が URI（https:/urn: など、またはプロファイルで sh:nodeKind sh:IRI / sh:class 指定）なら IRI として、それ以外はリテラルとして保存されます。\n\n' +
    '**日付の項目**（プロファイルのデータ型が xsd:date / dateTime / gYear / gYearMonth / EDTF、またはプロファイルがなく述語が prov:startedAtTime・prov:endedAtTime・schema:dateCreated など）に文字列を送ると、' +
    '歴史的な書き方として読み取ります: `天保5年` → `"1834"^^xsd:gYear`、`1834年頃` → `"1834~"^^EDTF`、`天保年間` → `"1830/1844"^^EDTF`、`2026/9/10` → `"2026-09-10"^^xsd:date`、' +
    '`前44年`・`44 BC` → `"-0043"^^xsd:gYear`（天文学的な年の数え方で、紀元前1年が 0000）、`2世紀` → `"0101/0200"^^EDTF`、`2世紀中頃` → `"0134~/0166~"^^EDTF`。' +
    'EDTF（`1834~`、`1830/1844`、`183X`、`XXXX`）もそのまま受け付けます。' +
    '書いた文字が値より多くを表すとき（年号・頃・年間など）は、元の文字を `hisrepo:<述語のローカル名>Text`（例 `hisrepo:startedAtTimeText`）にも保存します。' +
    'その述語を自分で送った場合は、送った内容が優先されます。読めない日付は 400 になります。',
  example: {
    [`${NS.rdfs}label`]: ['東京大学史料編纂所での資料調査'],
    [`${NS.prov}used`]: [EXAMPLE_SOURCE_URI],
    [`${NS.prov}startedAtTime`]: ['天保5年'],
    [`${NS.prov}endedAtTime`]: [{ value: '1834-05', type: 'literal', datatype: `${NS.xsd}gYearMonth` }],
  },
});

export const FieldError = z
  .object({ path: z.string(), message: z.string() })
  .openapi('FieldError', { example: { path: `${NS.rdfs}label`, message: '「ラベル」は必須です' } });

export const ErrorBody = z
  .object({
    error: z.string().openapi({ description: '人間向けのエラーメッセージ（日本語）' }),
    fieldErrors: z.array(FieldError).optional().openapi({ description: '入力値の検証エラー（400 のとき）' }),
    currentVersion: z.number().int().optional().openapi({ description: '409 のとき、サーバ上の最新の版番号' }),
  })
  .openapi('Error', { example: { error: 'リソースが見つかりません' } });

export const ResourceKind = z
  .enum(['activity', 'entity', 'agent', 'profile', 'schema', 'other'])
  .openapi('ResourceKind', { description: 'リソースの分類。作成できるのは activity / entity / agent のみ' });

export const Resource = z
  .object({
    id: z.string().openapi({ description: 'プロジェクト内で一意の ID（多くは UUID）' }),
    uri: z.string().openapi({ description: 'RDF 上の IRI' }),
    kind: ResourceKind,
    types: z.array(z.string()).openapi({ description: 'rdf:type のクラス IRI' }),
    typeLabels: z.array(z.string()).openapi({ description: 'types のローカル名' }),
    label: z.string().nullable(),
    startedAt: z.string().nullable().openapi({ description: 'prov:startedAtTime から導出（activity）' }),
    endedAt: z.string().nullable(),
    props: Props,
    version: z.number().int().openapi({ description: '版番号。更新・削除時に送り返します（楽観的排他制御）' }),
    createdBy: z.string().nullable(),
    updatedBy: z.string().nullable(),
    createdAt: z.string().openapi({ format: 'date-time' }),
    updatedAt: z.string().openapi({ format: 'date-time' }),
  })
  .openapi('Resource', {
    example: {
      id: EXAMPLE_RESOURCE_ID,
      uri: EXAMPLE_RESOURCE_URI,
      kind: 'activity',
      types: [`${H}Collecting`],
      typeLabels: ['Collecting'],
      label: '東京大学史料編纂所での資料調査',
      startedAt: '2026-09-01T10:00:00+09:00',
      endedAt: null,
      props: {
        [`${NS.rdfs}label`]: [{ type: 'literal', value: '東京大学史料編纂所での資料調査' }],
        [`${NS.prov}used`]: [{ type: 'uri', value: EXAMPLE_SOURCE_URI }],
      },
      version: 3,
      createdBy: 'user-abc',
      updatedBy: 'user-abc',
      createdAt: '2026-09-01T01:00:00.000Z',
      updatedAt: '2026-09-02T03:30:00.000Z',
    },
  });

export const Revision = z
  .object({
    version: z.number().int(),
    types: z.array(z.string()),
    props: Props,
    deleted: z.boolean(),
    userId: z.string().nullable(),
    createdAt: z.string().openapi({ format: 'date-time' }),
  })
  .openapi('Revision');

export const RevisionList = z
  .object({
    resource: z
      .object({
        version: z.number().int(),
        createdAt: z.string().openapi({ format: 'date-time' }),
        createdBy: z.string().nullable(),
        updatedAt: z.string().openapi({ format: 'date-time' }),
        updatedBy: z.string().nullable(),
        deletedAt: z.string().nullable().openapi({ format: 'date-time' }),
      })
      .nullable()
      .openapi({ description: '記録そのものの情報（削除済みでも返ります）。取り込んだ記録の最初の版がいつ・誰によるものかを示すのに使います。見つからなければ null' }),
    data: z.array(Revision),
  })
  .openapi('RevisionList');

// ---------------------------------------------------------------------------
// Profiles (SHACL)
// ---------------------------------------------------------------------------

export const PropertyShape = z
  .object({
    uri: z.string(),
    path: z.string().openapi({ description: 'sh:path（述語 IRI）' }),
    name: z.string(),
    description: z.string().nullable().optional(),
    datatype: z.string().nullable(),
    nodeKind: z.string().nullable().optional(),
    class: z.string().nullable().optional(),
    minCount: z.number().int().nullable(),
    maxCount: z.number().int().nullable(),
    order: z.number().int().nullable(),
    in: z.array(z.string()).optional().openapi({ description: 'sh:in。選択肢（「選択肢から選ぶ」）。ないときは省略' }),
    singleLine: z.boolean().nullable().optional().openapi({ description: 'dash:singleLine。false = 長い文章（複数行）' }),
  })
  .openapi('PropertyShape', {
    example: {
      uri: `${EXAMPLE_GRAPH}profiles/collecting#used`,
      path: `${NS.prov}used`,
      name: '使った史料',
      description: '閲覧・調査の対象とした史料',
      datatype: null,
      nodeKind: `${NS.sh}IRI`,
      class: `${NS.prov}Entity`,
      minCount: 1,
      maxCount: null,
      order: 2,
    },
  });

export const Profile = z
  .object({
    id: z.string().optional().openapi({ description: 'プロファイルのリソース ID（一覧・取得 API で返る）' }),
    uri: z.string(),
    label: z.string(),
    targetClass: z.string(),
    description: z.string().nullable().optional(),
    version: z.number().int().optional(),
    properties: z.array(PropertyShape),
  })
  .openapi('Profile', { description: 'SHACL NodeShape。入力フォームの項目定義です。' });

export const ValueKind = z
  .enum(['text', 'longText', 'date', 'agent', 'source', 'place', 'work', 'number', 'boolean', 'choice', 'url'])
  .openapi('ValueKind', {
    description:
      '「入れるもの」。datatype / nodeKind / class をどれも送らないときに、形を決めます。' +
      'text=文章（1 行, xsd:string）、longText=長い文章（xsd:string + dash:singleLine false）、date=日付（xsd:date。天保5年なども可）、' +
      'agent=人・組織（prov:Agent へのリンク）、source=史料・成果物（prov:Entity）、place=場所・所蔵機関（prov:Location）、work=作業の記録（prov:Activity）、' +
      'number=数（xsd:decimal）、boolean=はい・いいえ、choice=選択肢から選ぶ（`in` が必要）、url=URL（xsd:anyURI）',
  });

export const PropertyShapeInput = z
  .object({
    uri: z.string().nullable().optional().openapi({ description: '更新時、既存の sh:PropertyShape の IRI（同じ項目として残す）' }),
    path: z
      .string()
      .optional()
      .openapi({ description: '述語 IRI（接頭辞付き可）。空文字または省略すると、保存時に自動で決めます（よく使う述語、または項目名からプロジェクトの語彙を作ります）' }),
    name: z.string().openapi({ description: '項目名。path が空のときは必須' }),
    description: z.string().nullable().optional(),
    valueKind: ValueKind.optional(),
    datatype: z.string().nullable().optional(),
    nodeKind: z.string().nullable().optional(),
    class: z.string().nullable().optional(),
    minCount: z.number().int().nullable().optional(),
    maxCount: z.number().int().nullable().optional(),
    order: z.number().int().nullable().optional(),
    in: z.array(z.string()).nullable().optional().openapi({ description: 'sh:in の選択肢。省略すると保存済みのまま、null で削除' }),
    singleLine: z.boolean().nullable().optional().openapi({ description: 'dash:singleLine。false = 長い文章。省略すると保存済みのまま' }),
  })
  .openapi('PropertyShapeInput');

export const ProfileInput = z
  .object({
    label: z.string(),
    targetClass: z.string(),
    description: z.string().optional(),
    properties: z.array(PropertyShapeInput),
  })
  .openapi('ProfileInput', {
    example: {
      label: '資料調査',
      targetClass: `${H}Collecting`,
      description: '史料所蔵機関での調査活動',
      properties: [
        { path: `${NS.rdfs}label`, name: '名称', datatype: `${NS.xsd}string`, minCount: 1, maxCount: 1, order: 1 },
        { path: `${NS.prov}used`, name: '使った史料', nodeKind: `${NS.sh}IRI`, class: `${NS.prov}Entity`, order: 2 },
        { path: `${NS.prov}startedAtTime`, name: '開始日', datatype: `${NS.xsd}date`, maxCount: 1, order: 3 },
        { path: '', name: '場所・所蔵機関', valueKind: 'place', order: 4 },
        { path: '', name: '調査の方法', valueKind: 'choice', in: ['閲覧', '撮影', '複写の入手'], order: 5 },
        { path: '', name: '調査メモ', valueKind: 'longText', order: 6 },
      ],
    },
  });

// ---------------------------------------------------------------------------
// RDF import
// ---------------------------------------------------------------------------

export const ImportStats = z
  .object({
    dryRun: z.boolean().optional(),
    triples: z.number().int().optional(),
    subjects: z.number().int().optional(),
    created: z.number().int().optional(),
    updated: z.number().int().optional(),
    unchanged: z.number().int().optional(),
    byKind: z.record(z.string(), z.number().int()).optional(),
    entityGroups: z.record(z.string(), z.number().int()).optional().openapi({ description: '新しく作る史料・成果物の内訳（source / place / file）' }),
    preview: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .catchall(z.unknown())
  .openapi('ImportStats', {
    description: '取り込み結果',
    example: { dryRun: true, triples: 1240, subjects: 180, created: 12, updated: 3, unchanged: 165, byKind: { activity: 40, entity: 120, agent: 20 } },
  });

// ---------------------------------------------------------------------------
// Projects / me
// ---------------------------------------------------------------------------

export const ProjectSummary = z
  .object({
    id: z.string(),
    title: z.string().nullable().optional(),
    permissions: z.array(z.string()).optional(),
  })
  .catchall(z.unknown())
  .openapi('ProjectSummary', { example: { id: EXAMPLE_PROJECT, title: '近世村落文書の調査', permissions: ['read', 'write'] } });

export const ProjectListItem = z
  .object({
    id: z.string(),
    type: z.string().optional(),
    attributes: z.object({ title: z.string() }).catchall(z.unknown()),
    histact: z.object({
      recordCount: z.number().int().openapi({ description: '研究記録の件数（作業・史料・人。一覧画面に出す数）' }),
      resourceCount: z.number().int().openapi({ description: '入力項目の設定・語彙も含めた全件数' }),
      resourcesByKind: z.record(z.string(), z.number().int()),
      membership: z.object({
        permissions: z.array(z.string()),
        verifiedAt: z.string().openapi({ format: 'date-time' }),
        apiKeyCanWrite: z.boolean(),
        apiKeyWriteExpiresAt: z.string().nullable(),
      }),
      rdmSyncedAt: z.string().nullable().optional().openapi({ description: 'source=cache のとき、RDM と最後に同期した日時' }),
    }),
  })
  .catchall(z.unknown())
  .openapi('ProjectListItem', { description: 'GakuNin RDM のノード（OSFNode）に `histact` を足したもの' });

export const Me = z
  .object({
    user: z.object({ id: z.string(), name: z.string().nullable(), email: z.string().nullable(), authMethod: z.enum(['session', 'apikey', 'rdm_token']) }).catchall(z.unknown()),
    projects: z.array(ProjectSummary),
  })
  .catchall(z.unknown())
  .openapi('Me');

// ---------------------------------------------------------------------------
// Parameters
// ---------------------------------------------------------------------------

export const ProjectIdParam = z.string().openapi({
  param: { name: 'id', in: 'path', description: 'GakuNin RDM のプロジェクト ID' },
  example: EXAMPLE_PROJECT,
});

export const ResourceIdParam = z.string().openapi({
  param: { name: 'resourceId', in: 'path', description: 'リソース ID' },
  example: EXAMPLE_RESOURCE_ID,
});
