import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { NS } from '@/lib/rdf/terms';
import { AUTH, errors, json } from '../responses';
import { EXAMPLE_RESOURCE_URI, EXAMPLE_SOURCE_URI, ImportStats, ProjectIdParam, Props } from '../schemas';
import { z } from '../zod';

const TAG = 'RDF';

const TURTLE_EXAMPLE = `@prefix prov: <${NS.prov}> .
@prefix rdfs: <${NS.rdfs}> .
@prefix hisrepo: <${NS.hisrepo}> .

<${EXAMPLE_RESOURCE_URI}> a hisrepo:Collecting ;
  rdfs:label "東京大学史料編纂所での資料調査" ;
  prov:used <${EXAMPLE_SOURCE_URI}> .
`;

export function registerRdfPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}/rdf/export',
    tags: [TAG],
    summary: 'RDF エクスポート / Export project graph',
    description:
      'Postgres の内容からプロジェクトのグラフを 1 回のリクエストで書き出します。大きなプロジェクトでは処理時間の上限に当たることがあるため、' +
      '`GET /api/projects/{id}/rdf/subjects` でページごとに読み、手元でファイルにしてください（書き出し画面と `hisrepo rdf export` はそうしています）。',
    request: {
      params: z.object({ id: ProjectIdParam }),
      query: z.object({
        format: z.enum(['turtle', 'ntriples', 'jsonld', 'csv']).optional().openapi({ description: '既定は turtle。csv は研究記録 1 件 1 行（UTF-8 BOM 付き、列: 種類, タイトル, 説明, 開始日, 終了日, 関わった人, 場所, 使った史料, できた成果, 固有番号）' }),
        lang: z.enum(['ja', 'en']).optional().openapi({ description: 'csv の列名の言語' }),
        stats: z.enum(['1']).optional().openapi({ description: '件数だけ JSON で返す（records, subjects, triples）' }),
      }),
    },
    responses: {
      200: {
        description: 'RDF',
        content: {
          'text/turtle': { schema: z.string(), example: TURTLE_EXAMPLE },
          'application/n-triples': { schema: z.string() },
          'application/ld+json': { schema: z.record(z.string(), z.unknown()) },
          'text/csv': { schema: z.string() },
        },
      },
      ...errors(400, 401, 403, 404),
    },
  });

  const Subject = z
    .object({ uri: z.string().openapi({ description: '絶対 IRI、または "_:" で始まる空白ノード' }), types: z.array(z.string()), props: Props })
    .openapi('ParsedSubject');

  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}/rdf/subjects',
    tags: [TAG],
    summary: 'グラフをページごとに読む / Page through the project graph',
    description:
      'プロジェクトの（削除していない）リソースを IRI 順に返します。`next` を `after` に渡して、null になるまで読みます。' +
      'Turtle などへの書き出しは手元で行います（src/lib/rdf/serialize.ts）。読み取り権限は rdf/export と同じです。',
    request: {
      params: z.object({ id: ProjectIdParam }),
      query: z.object({
        after: z.string().optional().openapi({ description: '前のページの next' }),
        limit: z.number().int().min(1).max(1000).optional().openapi({ description: '既定 500' }),
      }),
    },
    responses: {
      200: json(
        '1 ページ分',
        z.object({ projectId: z.string(), graphUri: z.string(), subjects: z.array(Subject.extend({ kind: z.string() })), next: z.string().nullable() })
      ),
      ...errors(400, 401, 403, 404),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/projects/{id}/rdf/import',
    tags: [TAG],
    summary: 'RDF インポート（JSON の小分け）/ Import parsed RDF in batches',
    description:
      'Turtle / N-Triples は送る側で読み取り（ブラウザの取り込み画面、`hisrepo rdf import`）、相対 IRI はプロジェクトのグラフ URI で解決してから、' +
      '`subjects` を 500 件以内・4 MB 以内に分けて JSON で送ります（src/lib/import/batches.ts）。既存のトリプルは残り、同じものを何度送っても増えません。' +
      '`rdfs:subClassOf` を含むデータは、そのクラスの宣言を `context` に入れて各回に添えると、どの回でも同じように分類されます。' +
      '`dryRun=1` なら書き込まずに件数とプレビューだけ返します。Turtle の本文（text/turtle、multipart）は 415 になります。' +
      '自分のプロジェクトの IRI の末尾の UUID が、別のプロジェクトの記録の ID と重なっていると 409（`code: resource_id_in_use`、`count`、`examples`）で、書き込みも試行もしません（記録の ID は全プロジェクトで一意なため）。',
    security: AUTH,
    request: {
      params: z.object({ id: ProjectIdParam }),
      query: z.object({ dryRun: z.enum(['0', '1']).optional() }),
      body: {
        required: true,
        content: {
          'application/json': {
            schema: z.object({ subjects: z.array(Subject).max(500), context: z.array(Subject).max(5000).optional() }),
            example: {
              subjects: [
                {
                  uri: EXAMPLE_RESOURCE_URI,
                  types: [`${NS.hisrepo}Collecting`],
                  props: {
                    [`${NS.rdfs}label`]: [{ type: 'literal', value: '東京大学史料編纂所での資料調査' }],
                    [`${NS.prov}used`]: [{ type: 'uri', value: EXAMPLE_SOURCE_URI }],
                  },
                },
              ],
            },
          },
        },
      },
    },
    responses: {
      200: json('取り込み結果（この回の分）', ImportStats),
      ...errors(400, 401, 403, 409, 413, 415),
    },
  });
}
