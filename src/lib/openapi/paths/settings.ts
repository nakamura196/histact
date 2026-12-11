/**
 * Settings-area endpoints: standard profiles, deleted records (trash) and the Excel import.
 */
import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { AUTH, errors, json } from '../responses';
import { ProjectIdParam } from '../schemas';
import { z } from '../zod';

const params = z.object({ id: ProjectIdParam });

const RecordKind = z.enum(['activity', 'entity', 'agent']);

const DeletedRecord = z
  .object({
    id: z.string(),
    uri: z.string(),
    kind: z.string(),
    types: z.array(z.string()),
    displayLabel: z.string(),
    version: z.number().int().openapi({ description: '現在の版（元に戻すときの version に使う）' }),
    deletedAt: z.string(),
    deletedBy: z.string().nullable(),
    deletedVersion: z.number().int().nullable().openapi({ description: '削除された時点の版' }),
    uriTaken: z.boolean().openapi({ description: '同じ IRI の記録がすでにあり、元に戻せない' }),
  })
  .openapi('DeletedRecord');


export function registerSettingsPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: 'post',
    path: '/api/projects/{id}/profiles/install-standard',
    tags: ['Profiles'],
    summary: '標準の入力項目を入れる / Install standard profiles',
    description:
      '一次史料・人・場所・所蔵機関・歴史的知見と 7 つの作業の種類に、標準の入力項目の設定を作ります。' +
      'すでに設定がある種類は飛ばします（何度実行しても同じ結果）。`dryRun=1` なら作らずに結果だけ返します。\n\n' +
      'CLI: `hisrepo profiles install-standard <project> [--dry-run]`',
    security: AUTH,
    request: {
      params,
      query: z.object({ dryRun: z.enum(['0', '1']).optional() }),
      body: {
        required: false,
        content: {
          'application/json': {
            schema: z.object({
              locale: z.enum(['ja', 'en']).optional().openapi({ description: '項目名の言語（既定 ja）' }),
              only: z.array(z.string()).optional().openapi({ description: '標準設定の id（primary-source など）かクラス IRI に絞る' }),
            }),
          },
        },
      },
    },
    responses: {
      200: json('作るものがなかった（または dryRun）', z.object({}).catchall(z.unknown())),
      201: json(
        '作成しました',
        z.object({
          created: z.array(z.object({ id: z.string(), label: z.string(), targetClass: z.string() })),
          skipped: z.array(z.object({ targetClass: z.string(), label: z.string(), profileId: z.string(), reason: z.literal('has-profile') })),
          dryRun: z.boolean(),
        }),
        {
          created: [{ id: '6f0c…', label: '一次史料', targetClass: 'https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#PrimarySource' }],
          skipped: [{ targetClass: 'https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#Collecting', label: '史料の調査・収集', profileId: '1d2e…', reason: 'has-profile' }],
          dryRun: false,
        }
      ),
      ...errors(400, 401, 403, 502),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}/trash',
    tags: ['Resources'],
    summary: '削除した記録 / Deleted records',
    description:
      '削除した研究記録（作業・史料・人）を、新しく削除した順に返します。`all=1` で設定・語彙も含めます。' +
      '元に戻すには `POST /api/projects/{id}/resources/{resourceId}/restore` に `{ "version": <version> }` を送ります。\n\n' +
      'CLI: `hisrepo trash list <project>`',
    request: {
      params,
      query: z.object({
        limit: z.number().int().min(1).max(200).optional(),
        offset: z.number().int().min(0).optional(),
        kind: RecordKind.optional(),
        all: z.enum(['0', '1']).optional(),
      }),
    },
    responses: { 200: json('削除した記録', z.object({ data: z.array(DeletedRecord), count: z.number().int() })), ...errors(400, 401, 403, 404) },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}/convert/participants',
    tags: ['RDF'],
    summary: 'Excel テンプレートの参加者 / Participants for the Excel template',
    description:
      '「Excel から取り込む」のテンプレートは、ブラウザ（または `hisrepo excel template`）が手元で作ります。そこに載せる GakuNin RDM の参加者を返します。' +
      'ブラウザのセッションなら RDM から読み、API キーでは空の一覧です。テンプレートの形は src/lib/excel/template.ts。',
    security: AUTH,
    request: { params },
    responses: {
      200: json('参加者', z.object({ participants: z.array(z.object({ name: z.string(), id: z.string(), permission: z.string(), page: z.string() })) })),
      ...errors(400, 401, 403, 502),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}/convert/existing',
    tags: ['RDF'],
    summary: '名前の照合に使う記録 / Record titles for the Excel conversion',
    description:
      'Excel の変換はブラウザ（または `hisrepo excel convert` / `excel import`）が手元で行います（src/lib/excel/workbook.ts）。' +
      'シートに書かれた人・場所・史料の名前を既存の記録と照合するため、研究記録のタイトルを 2000 件ずつ返します。`next` を `after` に渡して、null になるまで読みます。' +
      '変換した結果は `POST /api/projects/{id}/rdf/import` に JSON で送ります。',
    security: AUTH,
    request: { params, query: z.object({ after: z.string().optional().openapi({ description: '前のページの next' }) }) },
    responses: {
      200: json(
        'タイトルの一覧',
        z.object({
          records: z.array(z.object({ uri: z.string(), kind: RecordKind, types: z.array(z.string()), label: z.string() })),
          next: z.string().nullable(),
        })
      ),
      ...errors(400, 401, 403),
    },
  });
}
