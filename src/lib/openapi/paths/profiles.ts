import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { NS } from '@/lib/rdf/terms';
import { AUTH, errors, json } from '../responses';
import { Profile, ProfileInput, ProjectIdParam } from '../schemas';
import { z } from '../zod';

const TAG = 'Profiles';
const base = '/api/projects/{id}/profiles';
const ProfileIdParam = z.string().openapi({ param: { name: 'profileId', in: 'path', description: 'プロファイル ID' } });

export function registerProfilePaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: 'get',
    path: base,
    tags: [TAG],
    summary: 'プロファイル一覧 / List profiles',
    request: { params: z.object({ id: ProjectIdParam }) },
    responses: { 200: json('一覧', z.object({ data: z.array(Profile) }).catchall(z.unknown())), ...errors(404) },
  });

  registry.registerPath({
    method: 'post',
    path: base,
    tags: [TAG],
    summary: 'プロファイル作成 / Create a profile',
    security: AUTH,
    request: {
      params: z.object({ id: ProjectIdParam }),
      body: { required: true, content: { 'application/json': { schema: ProfileInput } } },
    },
    responses: { 201: json('作成しました', z.object({ profile: Profile }).catchall(z.unknown())), ...errors(400, 401, 403, 502) },
  });

  registry.registerPath({
    method: 'get',
    path: `${base}/for-class`,
    tags: [TAG],
    summary: 'クラスに対応するプロファイル / Profile for a class',
    request: {
      params: z.object({ id: ProjectIdParam }),
      query: z.object({ class: z.string().openapi({ example: `${NS.hisrepo}Collecting` }) }),
    },
    responses: { 200: json('プロファイル（無ければ null）', z.object({ profile: Profile.nullable() }).catchall(z.unknown())), ...errors(400) },
  });

  registry.registerPath({
    method: 'get',
    path: `${base}/{profileId}`,
    tags: [TAG],
    summary: 'プロファイル取得 / Get a profile',
    request: { params: z.object({ id: ProjectIdParam, profileId: ProfileIdParam }) },
    responses: { 200: json('プロファイル', z.object({ profile: Profile }).catchall(z.unknown())), ...errors(404) },
  });

  registry.registerPath({
    method: 'put',
    path: `${base}/{profileId}`,
    tags: [TAG],
    summary: 'プロファイル更新 / Update a profile',
    description: 'プロパティ定義は送った内容で丸ごと置き換わります。version が必要です。',
    security: AUTH,
    request: {
      params: z.object({ id: ProjectIdParam, profileId: ProfileIdParam }),
      body: {
        required: true,
        content: { 'application/json': { schema: ProfileInput.extend({ version: z.number().int() }).openapi('UpdateProfileRequest') } },
      },
    },
    responses: { 200: json('更新しました', z.object({ profile: Profile }).catchall(z.unknown())), ...errors(400, 401, 403, 404, 409, 502) },
  });

  registry.registerPath({
    method: 'delete',
    path: `${base}/{profileId}`,
    tags: [TAG],
    summary: 'プロファイル削除 / Delete a profile',
    security: AUTH,
    request: {
      params: z.object({ id: ProjectIdParam, profileId: ProfileIdParam }),
      query: z.object({ version: z.number().int().optional() }),
    },
    responses: { 204: { description: '削除しました' }, ...errors(401, 403, 404, 409, 502) },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}/classes',
    tags: [TAG],
    summary: 'クラス一覧 / List classes',
    description: 'プロジェクトのスキーマに含まれるクラス（サブクラス関係から kind 別に分類）。',
    request: {
      params: z.object({ id: ProjectIdParam }),
      query: z.object({ kind: z.enum(['activity', 'entity', 'agent']).optional() }),
    },
    responses: {
      200: json(
        'クラス',
        z
          .object({ data: z.array(z.object({ uri: z.string(), label: z.string().nullable().optional() }).catchall(z.unknown())) })
          .catchall(z.unknown())
      ),
      ...errors(400),
    },
  });
}
