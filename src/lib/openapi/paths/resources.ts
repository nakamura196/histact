import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { NS } from '@/lib/rdf/terms';
import { AUTH, errors, json } from '../responses';
import {
  EXAMPLE_SOURCE_URI,
  FieldValues,
  ProjectIdParam,
  Resource,
  ResourceIdParam,
  ResourceKind,
  RevisionList,
} from '../schemas';
import { z } from '../zod';

const TAG = 'Resources';
const base = '/api/projects/{id}/resources';

export function registerResourcePaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: 'get',
    path: base,
    tags: [TAG],
    summary: 'リソース一覧 / List resources',
    description: '削除されていないリソースを作成日の新しい順に返します。',
    request: {
      params: z.object({ id: ProjectIdParam }),
      query: z.object({
        kind: ResourceKind.optional(),
        type: z.string().optional().openapi({ description: 'rdf:type のクラス IRI（完全な IRI）', example: `${NS.hisrepo}Collecting` }),
      }),
    },
    responses: {
      200: json('一覧', z.object({ data: z.array(Resource), count: z.number().int() })),
      ...errors(400),
    },
  });

  registry.registerPath({
    method: 'post',
    path: base,
    tags: [TAG],
    summary: 'リソース作成 / Create a resource',
    description:
      'kind と types（クラス IRI）と values を送ります。types[0] に対応するプロファイル（SHACL）があれば、必須項目・件数・型が検証されます。' +
      ' ID と IRI はサーバが採番します。',
    security: AUTH,
    request: {
      params: z.object({ id: ProjectIdParam }),
      body: {
        required: true,
        content: {
          'application/json': {
            schema: z
              .object({
                kind: z.enum(['activity', 'entity', 'agent']),
                types: z.array(z.string()).min(1),
                values: FieldValues,
              })
              .openapi('CreateResourceRequest'),
            example: {
              kind: 'activity',
              types: [`${NS.hisrepo}Collecting`],
              values: {
                [`${NS.rdfs}label`]: ['東京大学史料編纂所での資料調査'],
                [`${NS.prov}used`]: [EXAMPLE_SOURCE_URI],
                [`${NS.prov}startedAtTime`]: ['天保5年'],
              },
            },
          },
        },
      },
    },
    responses: {
      201: json('作成しました', z.object({ resource: Resource })),
      ...errors(400, 401, 403, 502),
    },
  });

  registry.registerPath({
    method: 'get',
    path: `${base}/{resourceId}`,
    tags: [TAG],
    summary: 'リソース取得 / Get a resource',
    request: { params: z.object({ id: ProjectIdParam, resourceId: ResourceIdParam }) },
    responses: {
      200: json('リソース', z.object({ resource: Resource })),
      ...errors(404),
    },
  });

  registry.registerPath({
    method: 'put',
    path: `${base}/{resourceId}`,
    tags: [TAG],
    summary: 'リソース更新 / Update a resource',
    description:
      '読み込んだ時点の version を必ず送ります。送った述語だけが配列ごと置き換わり、送らなかった述語は残ります。' +
      ' 空配列を送るとその述語を削除します。他の人が先に保存していると 409 を返します。',
    security: AUTH,
    request: {
      params: z.object({ id: ProjectIdParam, resourceId: ResourceIdParam }),
      body: {
        required: true,
        content: {
          'application/json': {
            schema: z
              .object({
                version: z.number().int(),
                types: z.array(z.string()).optional().openapi({ description: '省略すると現在の types を維持' }),
                values: FieldValues,
              })
              .openapi('UpdateResourceRequest'),
            example: {
              version: 3,
              values: {
                [`${NS.rdfs}comment`]: ['宗門人別改帳 3 冊を閲覧'],
                [`${NS.prov}endedAtTime`]: ['2026-09-01T17:00:00+09:00'],
              },
            },
          },
        },
      },
    },
    responses: {
      200: json('更新しました', z.object({ resource: Resource })),
      ...errors(400, 401, 403, 404, 409, 502),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: `${base}/{resourceId}`,
    tags: [TAG],
    summary: 'リソース削除 / Delete a resource',
    description: '論理削除です（履歴から復元可能）。version を付けると、他の人が更新していた場合 409 になります。',
    security: AUTH,
    request: {
      params: z.object({ id: ProjectIdParam, resourceId: ResourceIdParam }),
      query: z.object({ version: z.number().int().optional().openapi({ example: 3 }) }),
    },
    responses: {
      204: { description: '削除しました' },
      ...errors(401, 403, 404, 409, 502),
    },
  });

  registry.registerPath({
    method: 'get',
    path: `${base}/{resourceId}/revisions`,
    tags: [TAG],
    summary: '変更履歴 / Revision history',
    description: '版の一覧（`data`）と、記録そのものの作成・更新・削除の情報（`resource`）を返します。',
    request: { params: z.object({ id: ProjectIdParam, resourceId: ResourceIdParam }) },
    responses: {
      200: json('版の一覧', RevisionList),
    },
  });

  registry.registerPath({
    method: 'post',
    path: `${base}/{resourceId}/restore`,
    tags: [TAG],
    summary: '削除を取り消す・版に戻す / Undelete or roll back',
    description:
      '削除した記録を元に戻す、または `toVersion` の版の内容に戻します。置き換える前の状態も版として残るので、この操作自体も取り消せます。\n\n' +
      '`keep` に述語 IRI を並べると、その項目は今の値のまま残します（画面の「この版に戻す」は `http://schema.org/associatedMedia` を渡し、添付ファイルを外さないようにしています）。',
    security: AUTH,
    request: {
      params: z.object({ id: ProjectIdParam, resourceId: ResourceIdParam }),
      body: {
        required: false,
        content: {
          'application/json': {
            schema: z.object({
              toVersion: z.number().int().optional().openapi({ description: '戻したい版（revisions の version）。省略すると削除の取り消しだけ' }),
              version: z.number().int().optional().openapi({ description: '読み込んだ時点の今の版。変わっていれば 409' }),
              keep: z.array(z.string()).optional().openapi({ description: '今の値のまま残す述語 IRI' }),
            }),
            example: { toVersion: 1, version: 3, keep: ['http://schema.org/associatedMedia'] },
          },
        },
      },
    },
    responses: {
      200: json('元に戻しました', z.object({ resource: Resource })),
      ...errors(400, 401, 403, 404, 409),
    },
  });
}
