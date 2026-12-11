/**
 * OpenAPI 3.1 document for the HistAct API.
 *
 * Adding endpoints (for route owners):
 *   1. Create or edit `src/lib/openapi/paths/<module>.ts` exporting
 *      `register<Module>Paths(registry: OpenAPIRegistry)`.
 *   2. Add it to MODULES below (one line; keep alphabetical-ish order to avoid conflicts).
 *   3. Reuse shared shapes from ./schemas and helpers from ./responses
 *      (`errors(400, 401, …)`, `json()`, `AUTH`). Spread `...PLANNED` into an
 *      operation only while its route handler is not merged yet.
 *   Read operations (GET /api/projects/{id}/…) get the read-access security
 *   and 401/403/502 responses automatically (withReadAccess below).
 */
import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { registerApiKeyPaths } from './paths/api-keys';
import { registerBibliographyPaths } from './paths/bibliography';
import { registerBrowsePaths } from './paths/browse';
import { registerFilePaths } from './paths/files';
import { registerProfilePaths } from './paths/profiles';
import { registerProjectPaths } from './paths/projects';
import { registerRdfPaths } from './paths/rdf';
import { registerResourcePaths } from './paths/resources';
import { registerSearchPaths } from './paths/search';
import { registerSettingsPaths } from './paths/settings';
import { READ_AUTH, READ_ERRORS } from './responses';

type Module = (registry: OpenAPIRegistry) => void;

const MODULES: Module[] = [
  registerProjectPaths,
  registerResourcePaths,
  registerFilePaths,
  registerProfilePaths,
  registerRdfPaths,
  registerSearchPaths,
  registerBrowsePaths,
  registerApiKeyPaths,
  registerBibliographyPaths,
  registerSettingsPaths,
];

export function buildOpenApiDocument(opts: { serverUrl?: string } = {}) {
  const registry = new OpenAPIRegistry();
  registry.registerComponent('securitySchemes', 'bearerApiKey', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'hisrepo_… または GakuNin RDM のトークン',
    description:
      'プロフィール画面で発行した API キー（`Authorization: Bearer hisrepo_...`）、または GakuNin RDM の個人用アクセストークン。' +
      ' RDM のトークンなら、権限はブラウザでのログインと同じくその場で RDM に確かめ（7 日ルールなし）、RDM のファイルを扱う操作も使えます。',
  });
  registry.registerComponent('securitySchemes', 'sessionCookie', {
    type: 'apiKey',
    in: 'cookie',
    name: 'histact_session',
    description: 'ブラウザで GakuNin RDM にログインしたときのセッション（暗号化した HttpOnly の Cookie）',
  });
  for (const register of MODULES) register(registry);

  const generator = new OpenApiGeneratorV31(registry.definitions);
  return withReadAccess(generator.generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'HistAct API',
      version: '1.0.0',
      description:
        '歴史研究の調査過程を PROV-O で記録する HistAct の API です。データの正本は Postgres で、RDF は書き出し形式です。\n\n' +
        '- 認証: `Authorization: Bearer hisrepo_...`（API キー）またはブラウザのセッション\n' +
        '- 読み取り: GakuNin RDM でそのプロジェクトを見られる人だけ。RDM で公開のプロジェクトは認証なしでも読めます。' +
        '非公開なら 401（未ログイン）/ 403（権限なし）\n' +
        '- 更新は楽観的排他制御（`version`）。競合すると 409\n' +
        '- 日付の項目には 天保5年・1834年頃・天保年間 のような書き方や EDTF も送れます（FieldValues を参照）\n\n' +
        'CLI: `npm run -s hisrepo -- --help`。日本語の解説は docs/api/README.md。',
    },
    servers: [{ url: opts.serverUrl ?? '/' }],
    tags: [
      { name: 'Projects' },
      { name: 'Resources', description: 'アクティビティ・エンティティ・エージェントの読み書き' },
      { name: 'Files', description: 'GakuNin RDM のファイルと、記録への添付（ファイル本体は RDM に置いたまま）' },
      { name: 'Profiles', description: '入力項目の定義（SHACL）' },
      { name: 'RDF', description: 'インポート・エクスポート' },
      { name: 'Search' },
      { name: 'Browse', description: '閲覧画面用の読み取り API' },
      { name: 'API keys' },
      { name: 'Bibliography', description: 'DOI・ISBN から書誌情報を引く（読み取りのみ）' },
    ],
  }));
}

type Doc = ReturnType<OpenApiGeneratorV31['generateDocument']>;

/**
 * Every GET under /api/projects/{id} returns project data and is guarded by
 * assertCanRead: document that uniformly. Operations that need the browser
 * session (GakuNin RDM proxies) keep their own security.
 */
function withReadAccess(doc: Doc): Doc {
  for (const [path, item] of Object.entries(doc.paths ?? {})) {
    if (!path.startsWith('/api/projects/{id}')) continue;
    const op = item?.get;
    if (!op) continue;
    const sessionOnly = op.security?.length === 1 && 'sessionCookie' in op.security[0];
    if (sessionOnly) continue;
    op.security = READ_AUTH;
    op.responses = { ...op.responses, ...READ_ERRORS } as typeof op.responses;
  }
  return doc;
}
