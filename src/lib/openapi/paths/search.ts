import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { AUTH, errors, json } from '../responses';
import { ProjectIdParam, ResourceKind } from '../schemas';
import { z } from '../zod';

const TAG = 'Search';

const KIND_LIST = z.string().optional().openapi({
  description: 'activity / entity / agent / profile / schema / other。カンマ区切りで複数指定できます（例 `activity,entity,agent` = 研究記録だけ）',
  example: 'activity,entity,agent',
});

const SearchQuery = z.object({
  q: z.string().optional().openapi({ description: '検索語（200 文字まで）。kind か type を指定したときは省略可（一覧として使えます）', example: '宗門人別改帳' }),
  kind: KIND_LIST,
  type: z.string().optional().openapi({ description: 'rdf:type のクラス IRI' }),
  limit: z.number().int().min(1).max(100).optional().openapi({ description: '既定 20' }),
  offset: z.number().int().min(0).optional(),
});

const SearchHit = z
  .object({
    id: z.string(),
    projectId: z.string(),
    uri: z.string(),
    kind: ResourceKind,
    types: z.array(z.string()),
    typeLabels: z.array(z.string()),
    label: z.string().nullable(),
    displayLabel: z.string(),
    updatedAt: z.string().openapi({ format: 'date-time' }),
    matchedBy: z
      .array(z.enum(['uri', 'localName', 'label', 'reading', 'literal']))
      .openapi({ description: '一致した理由。`reading` は、よみ（schema:alternateName、または言語タグが ja-Hrkt / ja-Hira / ja-Kana の値）に一致したとき' }),
    matches: z.array(
      z.object({
        predicate: z.string(),
        predicateLabel: z.string(),
        fieldName: z.string().nullable().openapi({ description: '入力項目の設定での項目名（sh:name）。なければ null' }),
        datePredicate: z.string().nullable().openapi({ description: '日付の「書かれたとおりの文字」（…Text）に一致したとき、その日付の項目' }),
        reading: z.boolean().openapi({ description: 'よみの値に一致したとき true（画面では「よみに一致」）' }),
        snippet: z.object({ before: z.string(), match: z.string(), after: z.string() }),
      })
    ),
  })
  .openapi('SearchHit');

const SearchResult = {
  query: z.object({
    q: z.string(),
    kind: z.union([ResourceKind, z.array(ResourceKind)]).nullable(),
    type: z.string().nullable(),
  }),
  total: z.number().int(),
  limit: z.number().int(),
  offset: z.number().int(),
  tookMs: z.number().int(),
  data: z.array(SearchHit),
  loose: z.boolean().openapi({ description: 'そのままの語で見つからず、文字の間に別の文字が入るものも含めて探した結果のとき true（人別帳 → 人別改帳）' }),
  facets: z.object({
    kind: z.record(z.string(), z.number().int()),
    type: z.array(z.object({ type: z.string(), typeLabel: z.string(), count: z.number().int() })),
  }),
};

const QualityItem = z
  .object({
    id: z.string(),
    uri: z.string(),
    kind: ResourceKind,
    displayLabel: z.string(),
    typeLabels: z.array(z.string()),
    detail: z.record(z.string(), z.union([z.string(), z.boolean(), z.null()])).optional(),
  })
  .openapi('QualityItem');
const QualityList = z.object({ count: z.number().int(), items: z.array(QualityItem) });

const RecentAction = z
  .object({
    id: z.string(),
    uri: z.string(),
    kind: ResourceKind,
    types: z.array(z.string()),
    displayLabel: z.string(),
    action: z.enum(['created', 'updated', 'deleted', 'restored']),
    at: z.string().openapi({ format: 'date-time' }),
    userId: z.string().nullable().openapi({ description: '名前は GET /api/users/names で引けます' }),
    version: z.number().int().openapi({ description: 'この操作の後の版（作成 = 1）' }),
    currentVersion: z.number().int(),
    deletedNow: z.boolean().openapi({ description: '今も削除されたままか' }),
    canRestore: z.boolean().openapi({ description: '記録を削除したままにしている削除操作なら true（元に戻せる）' }),
  })
  .openapi('RecentAction');

export function registerSearchPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}/search',
    tags: [TAG],
    summary: 'プロジェクト内検索 / Search in a project',
    description:
      '名前・IRI のローカル名・すべての文字の値を部分一致で探します。IRI の完全一致も当たります。\n\n' +
      '- 大文字と小文字、全角と半角（NFKC）を区別しません\n' +
      '- ひらがなとカタカナ（シュウモン = しゅうもん）、小さい字（しよう = しょう）、ゐ・ゑ（= い・え）を区別しません。' +
      'かなの後の長音「ー」は、読みの書き方にそろえます（トーキョー = とうきょう、ケーザイ = けいざい）\n' +
      '- 辞書は使いません。**かなで漢字は見つかりません**。「しゅうもん」で宗門人別改帳を見つけるには、' +
      'その記録の「よみ」（schema:alternateName）に読みを入れておきます。一致すると `matchedBy` に `reading`、`matches[].reading` が true になります\n' +
      '- そのままの語で 0 件なら、文字の間に別の文字を許して探し直します（人別帳 → 人別改帳、`loose: true`）',
    request: { params: z.object({ id: ProjectIdParam }), query: SearchQuery },
    responses: {
      200: json('検索結果', z.object(SearchResult)),
      ...errors(400),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/search',
    tags: [TAG],
    summary: '横断検索 / Search across projects',
    description: 'プロジェクト内検索と同じ条件で、参加しているすべてのプロジェクトを探します。`project` を繰り返すと対象を絞れます。',
    security: AUTH,
    request: {
      query: SearchQuery.extend({ project: z.string().optional().openapi({ description: 'プロジェクト ID（繰り返し指定可）' }) }),
    },
    responses: {
      200: json('検索結果', z.object({ ...SearchResult, projects: z.array(z.object({ id: z.string(), title: z.string().nullable() })) })),
      ...errors(400, 401),
    },
  });

  const LinkedRecordSummary = z.object({
    id: z.string(),
    uri: z.string(),
    kind: ResourceKind,
    label: z.string(),
    type: z.string(),
  });

  registry.registerPath({
    method: 'get',
    path: '/api/cross-project/compare',
    tags: [TAG],
    summary: '複数プロジェクト横断の共通要素・知見比較 / Cross-project shared elements & findings comparison',
    description:
      '閲覧権限のある複数プロジェクトを横断し、DOI・外部 URL・正規化名称で共通するソフトウェア・史料/データ・引用文献・場所・人物・作業をまとめて返します。' +
      '各プロジェクトでの利用作業と、そこから導かれた知見・叙述（HistoricalKnowledge / HistoricalDescription）も Postgres のみで追跡します（トリプルストア不使用）。',
    security: AUTH,
    request: {
      query: z.object({
        q: z.string().optional().openapi({ description: '名称・URL で絞り込む検索語（200 文字まで）' }),
        category: z
          .enum(['software', 'source', 'cited', 'place', 'agent', 'activity', 'other'])
          .optional()
          .openapi({ description: '共通要素の区分で絞り込み' }),
        minProjects: z.number().int().min(1).max(50).optional().openapi({ description: '最低プロジェクト数（既定 2）' }),
        project: z.string().optional().openapi({ description: '対象プロジェクト ID（繰り返し指定可）' }),
        limit: z.number().int().min(1).max(200).optional().openapi({ description: '返すグループ数の上限（既定 100）' }),
      }),
    },
    responses: {
      200: json(
        '複数プロジェクト比較結果',
        z.object({
          query: z.object({ q: z.string(), category: z.string().nullable(), minProjects: z.number().int() }),
          tookMs: z.number().int(),
          projects: z.array(z.object({ id: z.string(), title: z.string().nullable() })),
          totalGroups: z.number().int(),
          countsByCategory: z.record(z.string(), z.number().int()),
          groups: z.array(
            z.object({
              key: z.string(),
              label: z.string(),
              category: z.enum(['software', 'source', 'cited', 'place', 'agent', 'activity', 'other']),
              matchBasis: z.enum(['doi', 'url', 'label']),
              canonicalUrl: z.string().nullable(),
              projectCount: z.number().int(),
              occurrenceCount: z.number().int(),
              occurrences: z.array(
                z.object({
                  projectId: z.string(),
                  projectTitle: z.string().nullable(),
                  resourceId: z.string(),
                  uri: z.string(),
                  kind: ResourceKind,
                  types: z.array(z.string()),
                  label: z.string(),
                  externalUrl: z.string().nullable(),
                  activities: z.array(LinkedRecordSummary),
                  activityTotal: z.number().int(),
                  findings: z.array(LinkedRecordSummary),
                  findingTotal: z.number().int(),
                })
              ),
            })
          ),
        })
      ),
      ...errors(400, 401),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}/stats',
    tags: [TAG],
    summary: '件数とデータの点検 / Stats and data check',
    description:
      '記録の件数と、直したほうがよいかもしれない記録（データの点検）を返します。件数は常に全体の数で、`items` は `sample` 件まで。\n\n' +
      '- `missingLabel`: 名前のない記録\n' +
      '- `activitiesMissingDates`: 開始日のない作業（`checkEndDates=1` なら終了日もない作業）。detail: `{ missingStartedAt, missingEndedAt }`\n' +
      '- `nonStandardDates`: 日付の書き方が標準でない記録。日付の値を src/lib/dates で読み、そのデータ型として読めないものを出します' +
      '（xsd:gYear / gYearMonth / date / dateTime と EDTF の `1834~`・`1830/1844`・`XXXX` は標準。値に `天保5年` を直接入れたものなどが対象）。detail: `{ predicate, value }`\n' +
      '- `danglingReferences`: 見つからない記録につながっている項目。detail: `{ predicate, target, targetDeleted }`\n\n' +
      '終了日がないのは歴史研究では普通なので、既定では点検しません。',
    request: {
      params: z.object({ id: ProjectIdParam }),
      query: z.object({
        sample: z.number().int().min(0).max(200).optional().openapi({ description: '各 items の件数（既定 20）' }),
        checkEndDates: z.enum(['0', '1']).optional(),
      }),
    },
    responses: {
      200: json(
        '集計',
        z.object({
          project: z.object({ id: z.string(), title: z.string().nullable(), exists: z.boolean() }),
          lastUpdatedAt: z.string().nullable().openapi({ format: 'date-time' }),
          total: z.number().int().openapi({ description: '研究記録（作業・史料・人・場所）の件数。添付ファイルは数えない' }),
          records: z.object({ activity: z.number().int(), entity: z.number().int(), agent: z.number().int() }),
          entityGroups: z
            .object({ source: z.number().int(), place: z.number().int(), file: z.number().int() })
            .openapi({ description: 'entity の内訳: 史料・成果物 / 場所・所蔵機関 / 添付ファイル（schema:MediaObject）' }),
          settings: z.object({
            profiles: z.number().int().openapi({ description: '入力項目の設定（sh:NodeShape）の数' }),
            vocabulary: z.number().int().openapi({ description: '語彙（kind=schema）の件数' }),
          }),
          byKind: z.record(z.string(), z.number().int()).openapi({ description: 'kind ごとの行数（設定・語彙を含む）' }),
          byClass: z.array(z.object({ kind: ResourceKind, type: z.string(), typeLabel: z.string(), count: z.number().int() })),
          quality: z.object({
            missingLabel: QualityList,
            activitiesMissingDates: QualityList,
            nonStandardDates: QualityList,
            danglingReferences: QualityList.extend({ resources: z.number().int() }),
          }),
          options: z.object({ checkEndDates: z.boolean() }),
          tookMs: z.number().int(),
        })
      ),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}/recent',
    tags: [TAG],
    summary: '最近の操作 / Recent actions',
    description: '研究記録（作業・史料・人）への操作を新しい順に返します。`all=1` なら入力項目の設定・語彙も含めます。削除を元に戻すには `canRestore` の操作の記録に対して restore を呼びます。',
    request: {
      params: z.object({ id: ProjectIdParam }),
      query: z.object({
        limit: z.number().int().min(1).max(100).optional().openapi({ description: '既定 10' }),
        all: z.enum(['0', '1']).optional(),
      }),
    },
    responses: { 200: json('最近の操作', z.object({ actions: z.array(RecentAction) })) },
  });

  const Ref = z.object({ id: z.string(), label: z.string() });
  const Item = z.object({
    id: z.string(),
    label: z.string(),
    type: z.string().openapi({ description: '代表のクラス IRI（画面のバッジの名前になる）' }),
    role: z
      .enum(['question', 'finding', 'description', 'relation', 'data', 'figure', 'script', 'source', 'cited', 'other'])
      .openapi({ description: '役割。どの作業からも生まれていない二次文献などは `cited`（引用文献）' }),
  });
  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}/structure',
    tags: [TAG],
    summary: '研究の構造 / Research structure',
    description:
      'プロジェクトの記録を役割で整理して返します（画面「研究の構造」の元データ）。1 回の読み取りで計算し、保存はしません。\n\n' +
      '- `stages`: 研究の段階（HisRePO の作業のクラスを `histact:browseOrder` の順に）。各段階の `activities`（作業と、`prov:wasGeneratedBy` / `prov:generated` でつながる成果 `outputs`）と、その段階の作業が `hisrepo:citing` で引いた文献 `cited`\n' +
      '- `unplaced` / `citedUnplaced`: どの作業からも生まれていない記録 / どの作業からも引用されていない文献\n' +
      '- `questions` / `descriptions` / `findings` / `relations`: 論証。`relations` は `hisrepo:source` → `hisrepo:target` と、関係の種類（`schema:additionalType` の IRI。`hisrepo:Hence` など）\n' +
      '- `unansweredDescriptionIds`: 問い（`hisrepo:satisfies`）に答えておらず、答える叙述の根拠（関係の起点、`prov:wasDerivedFrom`）にもなっていない叙述\n' +
      '- `unusedFindingIds`: 関係の起点にも、叙述の `prov:wasDerivedFrom` にもなっていない知見',
    security: AUTH,
    request: { params: z.object({ id: ProjectIdParam }) },
    responses: {
      200: json(
        '研究の構造',
        z.object({
          projectId: z.string(),
          counts: z.object({
            activities: z.number().int(),
            questions: z.number().int(),
            findings: z.number().int(),
            descriptions: z.number().int(),
            relations: z.number().int(),
            data: z.number().int(),
            figures: z.number().int(),
            citedWorks: z.number().int(),
          }),
          stages: z.array(
            z.object({
              key: z.string().openapi({ description: '段階のクラス IRI。HisRePO のクラスに当たらない作業は `other`' }),
              activities: z.array(z.object({ id: z.string(), label: z.string(), type: z.string(), outputs: z.array(Item) })),
              cited: z.array(Ref),
            })
          ),
          unplaced: z.array(Item),
          citedUnplaced: z.array(Ref),
          questions: z.array(z.object({ id: z.string(), label: z.string(), descriptionIds: z.array(z.string()) })),
          descriptions: z.array(z.object({ id: z.string(), label: z.string(), questionIds: z.array(z.string()), derivedFromIds: z.array(z.string()) })),
          findings: z.array(Ref),
          relations: z.array(
            z.object({
              id: z.string(),
              label: z.string(),
              kindOfRelation: z.string().nullable().openapi({ description: '関係の種類（ColligationType）の IRI' }),
              sourceId: z.string().nullable(),
              targetId: z.string().nullable(),
            })
          ),
          unansweredDescriptionIds: z.array(z.string()),
          unusedFindingIds: z.array(z.string()),
        })
      ),
      ...errors(401, 403, 404),
    },
  });
}
