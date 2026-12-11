import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { errors, json } from '../responses';
import { ProjectIdParam } from '../schemas';
import { z } from '../zod';

const TAG = 'Browse';
const Anything = z.record(z.string(), z.unknown());

type Route = { path: string; summary: string; query?: Record<string, string>; typeParam?: boolean };

const ROUTES: Route[] = [
  { path: '/activities/hierarchy', summary: 'アクティビティのクラス階層と件数' },
  { path: '/activities/by-type/{type}', summary: 'クラス別アクティビティ一覧', typeParam: true },
  { path: '/activities/instance', summary: 'アクティビティ 1 件（IRI 指定）', query: { uri: 'アクティビティの IRI' } },
  { path: '/entities/hierarchy', summary: 'エンティティのクラス階層と件数' },
  { path: '/entities/by-type/{type}', summary: 'クラス別エンティティ一覧', typeParam: true },
  { path: '/agents/hierarchy', summary: 'エージェントのクラス階層と件数' },
  { path: '/agents/by-type/{type}', summary: 'クラス別エージェント一覧', typeParam: true },
  { path: '/entity', summary: 'エンティティ 1 件（IRI 指定）', query: { uri: 'エンティティの IRI' } },
  { path: '/timeline', summary: 'タイムライン（開始・終了日時のあるアクティビティ）' },
];

/** Read endpoints used by the browsing UI. Response shapes are UI-oriented and loosely typed here. */
export function registerBrowsePaths(registry: OpenAPIRegistry) {
  for (const r of ROUTES) {
    const params = r.typeParam
      ? z.object({
          id: ProjectIdParam,
          type: z.string().openapi({ param: { name: 'type', in: 'path', description: 'クラスのローカル名または URL エンコードした IRI' } }),
        })
      : z.object({ id: ProjectIdParam });
    const query = r.query
      ? z.object(Object.fromEntries(Object.entries(r.query).map(([k, d]) => [k, z.string().openapi({ description: d })])))
      : undefined;
    registry.registerPath({
      method: 'get',
      path: `/api/projects/{id}${r.path}`,
      tags: [TAG],
      summary: r.summary,
      request: { params, ...(query ? { query } : {}) },
      responses: { 200: json('結果', Anything), ...errors(400, 404) },
    });
  }
}
