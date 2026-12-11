import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { AUTH, errors, json } from '../responses';
import { EXAMPLE_PROJECT, Me, ProjectIdParam, ProjectListItem, ProjectSummary } from '../schemas';
import { z } from '../zod';

const TAG = 'Projects';

export function registerProjectPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: 'get',
    path: '/api/me',
    tags: [TAG],
    summary: '自分の情報 / Current user',
    description: '認証中のユーザーと、権限が確認済みのプロジェクト一覧。API キーの動作確認に使えます。',
    security: AUTH,
    responses: { 200: json('ユーザー', Me), ...errors(401) },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/projects',
    tags: [TAG],
    summary: 'プロジェクト一覧 / List projects',
    description:
      '参加しているプロジェクト。ブラウザのセッションか GakuNin RDM のトークンなら RDM から取得し（`source: "rdm"`）、HistAct の API キーでは保存済みの情報を返します（`source: "cache"`）。' +
      '各プロジェクトの `histact.recordCount` は研究記録（作業・史料・人）の件数で、一覧画面に出す数です。`resourceCount` は入力項目の設定・語彙も含めた全件数です。',
    security: AUTH,
    request: {
      query: z.object({
        page: z.number().int().min(1).optional(),
        per_page: z.number().int().min(1).optional(),
      }),
    },
    responses: {
      200: json(
        '一覧',
        z.object({
          data: z.array(ProjectListItem),
          links: z.object({ next: z.string().nullable(), prev: z.string().nullable() }),
          meta: z.object({ page: z.number().int(), perPage: z.number().int(), total: z.number().int().nullable() }),
          source: z.enum(['rdm', 'cache']),
          stale: z.boolean(),
          warning: z.object({ error: z.string(), code: z.string() }).optional(),
        })
      ),
      ...errors(401),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/projects',
    tags: [TAG],
    summary: 'プロジェクトを作る / Create a project',
    description:
      'GakuNin RDM に **非公開** のプロジェクトを、呼び出した人の RDM のトークンで作り、HistAct に登録します。' +
      ' 作った人は RDM の管理者になります。`standardProfiles` が false でなければ、標準の入力項目も入れます。' +
      ' ブラウザのセッションか、GakuNin RDM の個人用アクセストークン（`Authorization: Bearer`）が必要です。HistAct の API キーだけでは 403 `rdm_token_required`。' +
      ' 同じ名前でも新しく作ります（重複の確認はしません）。',
    security: AUTH,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: z
              .object({
                title: z.string().min(1).max(200).openapi({ description: 'プロジェクトの名前' }),
                description: z.string().max(2000).optional().openapi({ description: 'RDM に表示される説明' }),
                standardProfiles: z.boolean().optional().openapi({ description: '標準の入力項目を入れる（既定 true）' }),
              })
              .openapi('CreateProjectRequest'),
            example: { title: 'HistAct 試験（架空データ）', description: '試験用。データはすべて架空です。' },
          },
        },
      },
    },
    responses: {
      201: json(
        '作りました',
        z.object({
          project: z.object({
            id: z.string().openapi({ example: EXAMPLE_PROJECT }),
            title: z.string(),
            rdmUrl: z.string().openapi({ description: 'RDM でプロジェクトを開く URL' }),
            histactUrl: z.string().openapi({ description: 'HistAct でプロジェクトを開く URL' }),
          }),
          standardProfiles: z.object({ created: z.number().int().openapi({ description: '入れた標準の入力項目の数' }) }),
        })
      ),
      ...errors(400, 401, 403),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}',
    tags: [TAG],
    summary: 'プロジェクト取得 / Get a project',
    security: AUTH,
    request: { params: z.object({ id: ProjectIdParam }) },
    responses: { 200: json('プロジェクト', z.object({ data: ProjectSummary }).catchall(z.unknown())), ...errors(400, 401, 403, 404) },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/users/names',
    tags: [TAG],
    summary: '利用者の表示名 / Display names for user ids',
    description:
      '記録の createdBy / updatedBy、履歴の userId などの利用者 ID を、画面に出す名前にします（「史料 花子 さんが」）。' +
      '分からない ID は `names` に含まれません。`project` を付けると、ブラウザのセッションで足りない名前を GakuNin RDM の参加者から補います（10 分に 1 回まで）。',
    security: AUTH,
    request: {
      query: z.object({
        ids: z.string().openapi({ description: 'カンマ区切りの利用者 ID（200 件まで）', example: 'abc12,def34' }),
        project: z.string().optional().openapi({ description: 'GakuNin RDM のプロジェクト ID', example: EXAMPLE_PROJECT }),
      }),
    },
    responses: {
      200: json('名前', z.object({ names: z.record(z.string(), z.string()) }), { names: { abc12: '史料 花子' } }),
      ...errors(400, 401),
    },
  });
}
