import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { ASSOCIATED_MEDIA } from '@/lib/attachments/model';
import { json } from '../responses';
import { EXAMPLE_GRAPH, EXAMPLE_PROJECT, ErrorBody, ProjectIdParam, Resource } from '../schemas';
import { z } from '../zod';

const TAG = 'Files';
const base = '/api/projects/{id}';

/** Only the browser session carries the user's GakuNin RDM token. */
const SESSION = [{ sessionCookie: [] }];
/** Upload / attach also accept an API key together with the caller's own RDM token (notebooks). */
const SESSION_OR_KEY_WITH_RDM_TOKEN: Array<Record<string, string[]>> = [{ sessionCookie: [] }, { bearerApiKey: [] }];
const RdmTokenHeader = z.object({
  'x-rdm-access-token': z.string().optional().openapi({
    description:
      'API キーで呼ぶときに必要。呼び出す人自身の GakuNin RDM 個人用アクセストークン。' +
      ' RDM に持ち主を問い合わせ、API キーの持ち主と同じ人のときだけ、この 1 回の要求に使います（保存しません）。' +
      ' 別人のトークンは 403 `rdm_token_user_mismatch`、使えないトークンは 401 `rdm_token_invalid`',
  }),
});
const KEY_WITH_RDM_TOKEN_NOTE =
  ' GakuNin RDM の個人用アクセストークンを `Authorization: Bearer` に入れて呼べます（ノートブックからの記録用。docs/api/README.md §8）。' +
  ' HistAct の API キーで呼ぶときは、ご自身の RDM トークンを `X-RDM-Access-Token` ヘッダで添えます。';

const EXAMPLE_FILE_ID = '6aa6d7201589e00011b58698';
const EXAMPLE_MEDIA_URI = `${EXAMPLE_GRAPH}entities/9d1f7a52-2c1b-4f0e-8a3d-6b5c4e3f2a10`;

const rdmError = (description: string, example: string, code?: string) => ({
  description,
  content: { 'application/json': { schema: ErrorBody, example: { error: example, ...(code ? { code } : {}) } } },
});

const RDM_ERRORS = {
  401: rdmError('ブラウザでのログインが必要です（期限切れを含む）', 'GakuNin RDM のログインの有効期限が切れています。再ログインしてください', 'token_expired'),
  403: rdmError(
    'HistAct の API キーだけでは呼べません（`code: rdm_token_required`。RDM のトークンで呼んでください）。または RDM 上の権限がありません',
    'このエンドポイントは GakuNin RDM を直接呼び出すため、ブラウザでのログインか、GakuNin RDM の個人用アクセストークンでの呼び出しが必要です（HistAct の API キーには RDM のアクセストークンが含まれません）',
    'rdm_token_required'
  ),
  404: rdmError('GakuNin RDM 上に見つかりません', 'GakuNin RDM 上に対象が見つかりません（削除されたか、閲覧権限がありません）', 'not_found'),
  502: rdmError('GakuNin RDM でエラー', 'GakuNin RDM でエラーが発生しました。時間をおいて再度お試しください', 'upstream'),
};

/** OSF v2 file record (JSON:API), passed through from GakuNin RDM. Only commonly used fields are listed. */
const RdmFile = z
  .object({
    id: z.string().openapi({ description: 'RDM のファイル ID', example: EXAMPLE_FILE_ID }),
    type: z.string(),
    attributes: z
      .object({
        name: z.string(),
        kind: z.enum(['file', 'folder']),
        path: z.string(),
        size: z.number().int().nullable().optional(),
        provider: z.string(),
        materialized_path: z.string().optional(),
        date_modified: z.string().nullable().optional(),
      })
      .passthrough(),
    links: z
      .object({
        html: z.string().optional().openapi({ description: 'RDM の画面でファイルを開く URL（ファイルのみ）' }),
        download: z.string().optional(),
        upload: z.string().optional(),
      })
      .passthrough(),
  })
  .passthrough()
  .openapi('RdmFile', { description: 'GakuNin RDM（OSF v2 API）のファイル / フォルダ。RDM の応答をそのまま中継します' });

const Attachment = z
  .object({
    id: z.string().nullable().openapi({ description: 'ファイルを表すリソース（schema:MediaObject）の ID。プロジェクト外の IRI なら null' }),
    uri: z.string(),
    name: z.string(),
    contentUrl: z.string().nullable().openapi({ description: 'RDM でファイルを開く URL（schema:contentUrl）' }),
    encodingFormat: z.string().nullable().openapi({ description: 'MIME タイプ（拡張子から推定）' }),
    contentSize: z.number().int().nullable().openapi({ description: 'バイト数（登録時点）' }),
    dateModified: z.string().nullable(),
    fileId: z.string().nullable().openapi({ description: 'RDM のファイル ID（dcterms:identifier）' }),
  })
  .openapi('Attachment');

export function registerFilePaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: 'get',
    path: `${base}/storage`,
    tags: [TAG],
    summary: 'ストレージ一覧 / List RDM storage providers',
    description: 'GakuNin RDM プロジェクトのストレージ（osfstorage など）を返します。**ブラウザのセッションが必要です**（API キーは 403 `rdm_token_required`）。',
    security: SESSION,
    request: { params: z.object({ id: ProjectIdParam }) },
    responses: {
      200: json('RDM の応答', z.object({ data: z.array(RdmFile) }).passthrough()),
      ...RDM_ERRORS,
    },
  });

  registry.registerPath({
    method: 'get',
    path: `${base}/storage/{storageId}`,
    tags: [TAG],
    summary: 'フォルダの中身 / List files in a storage folder',
    description: 'ストレージの最上位、または `fid` で指定したフォルダの中身を返します。**ブラウザのセッションが必要です**。',
    security: SESSION,
    request: {
      params: z.object({
        id: ProjectIdParam,
        storageId: z.string().openapi({ param: { name: 'storageId', in: 'path' }, description: '`osfstorage` または `<projectId>:osfstorage`', example: 'osfstorage' }),
      }),
      query: z.object({ fid: z.string().optional().openapi({ description: 'フォルダのファイル ID（省略すると最上位）' }) }),
    },
    responses: {
      200: json('RDM の応答', z.object({ data: z.array(RdmFile) }).passthrough()),
      ...RDM_ERRORS,
    },
  });

  registry.registerPath({
    method: 'post',
    path: `${base}/storage/{storageId}/upload`,
    tags: [TAG],
    summary: 'RDM へアップロード / Upload a file to RDM',
    description:
      'multipart/form-data の `file` を GakuNin RDM（WaterButler）に保存します。HistAct にはファイル本体を保存しません。' +
      ' 同じ名前のファイルが既にあると RDM が 409 を返し、この API は 400（`upstreamStatus: 409`）を返します。' +
      ' 応答は WaterButler の形で、`data.id` は `osfstorage/<ファイル ID>` です（そのまま attachments の `fileId` に渡せます）。**ブラウザのセッションが必要です**。' +
      KEY_WITH_RDM_TOKEN_NOTE,
    security: SESSION_OR_KEY_WITH_RDM_TOKEN,
    request: {
      params: z.object({ id: ProjectIdParam, storageId: z.string().openapi({ param: { name: 'storageId', in: 'path' }, example: 'osfstorage' }) }),
      headers: RdmTokenHeader,
      body: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: z.object({
              file: z.string().openapi({ format: 'binary' }),
              folderId: z.string().optional().openapi({ description: '保存先フォルダのファイル ID（省略すると最上位）' }),
            }),
          },
        },
      },
    },
    responses: {
      200: json(
        'WaterButler の応答',
        z.object({ data: z.object({ id: z.string(), attributes: z.object({ name: z.string(), size: z.number().optional() }).passthrough() }).passthrough() }),
        { data: { id: `osfstorage/${EXAMPLE_FILE_ID}`, type: 'files', attributes: { name: '宗門人別改帳_001.jpg', path: `/${EXAMPLE_FILE_ID}`, size: 482113 } } }
      ),
      400: rdmError('入力が不正', 'GakuNin RDM がリクエストを受け付けませんでした (400)', 'bad_request'),
      409: rdmError('同じ名前のファイルが既にある（upstreamStatus: 409）', '同じ名前のファイルが GakuNin RDM に既にあります。ファイル名を変えるか、既にあるファイルを選んでください', 'conflict'),
      ...RDM_ERRORS,
    },
  });

  registry.registerPath({
    method: 'get',
    path: `${base}/files/{fileId}`,
    tags: [TAG],
    summary: 'RDM ファイルの詳細 / Get an RDM file',
    description: '**ブラウザのセッションが必要です**。',
    security: SESSION,
    request: { params: z.object({ id: ProjectIdParam, fileId: z.string().openapi({ param: { name: 'fileId', in: 'path' }, example: EXAMPLE_FILE_ID }) }) },
    responses: { 200: json('RDM の応答', z.object({ data: RdmFile })), ...RDM_ERRORS },
  });

  registry.registerPath({
    method: 'get',
    path: `${base}/files/{fileId}/content`,
    tags: [TAG],
    summary: 'ファイルの中身（プレビュー） / File bytes for previews',
    description:
      '添付ファイルの中身を、サインインした本人の GakuNin RDM トークンで RDM から取得して返します（HistAct には保存しません）。' +
      ' 画面の縮小表示と拡大表示が使います。**ブラウザのセッションが必要です**。未ログインは公開プロジェクトでも 401、API キーは 403 `rdm_token_required`。\n\n' +
      '- `variant=thumb`（既定）: JPEG / PNG / GIF / WebP の画像で、20 MB まで。長辺 360 px 以下の WebP に縮小して返します（縮小できない環境では元の画像）。\n' +
      '- `variant=full`: 同じ種類の画像を 50 MB まで返します（4 MB を超えると長辺 2560 px の WebP に縮小）。PDF は 100 MB までをダウンロードとして返します（`Content-Disposition: attachment`）。\n\n' +
      'SVG（スクリプトを含められるため）とその他の種類は 415 `unsupported_type`、中身が画像でなければ 415 `not_an_image`、大きすぎれば 413 `too_large`。' +
      ' 別のプロジェクトのファイルは 403 `other_project`、フォルダは 400 `not_a_file`。' +
      ' RDM が RDM 以外のホストへ転送しようとした場合はトークンを送らずに止め、502 `redirect_refused` を返します。' +
      ' 成功時は `Cache-Control: private, max-age=300` と `X-Content-Type-Options: nosniff` を付けます。エラーは `no-store` の JSON です。',
    security: SESSION,
    request: {
      params: z.object({ id: ProjectIdParam, fileId: z.string().openapi({ param: { name: 'fileId', in: 'path' }, example: EXAMPLE_FILE_ID }) }),
      query: z.object({ variant: z.enum(['thumb', 'full']).optional().openapi({ description: '`thumb`（縮小、既定）か `full`（拡大表示 / PDF のダウンロード）' }) }),
    },
    responses: {
      200: {
        description: '画像（thumb は通常 image/webp）、または PDF（attachment）',
        content: {
          'image/webp': { schema: z.string().openapi({ format: 'binary' }) },
          'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) },
          'image/png': { schema: z.string().openapi({ format: 'binary' }) },
          'image/gif': { schema: z.string().openapi({ format: 'binary' }) },
          'application/pdf': { schema: z.string().openapi({ format: 'binary' }) },
        },
      },
      400: rdmError('variant / fileId が不正、またはフォルダ', 'フォルダは表示できません。ファイルを選んでください', 'not_a_file'),
      401: rdmError('サインインしていない（公開プロジェクトでも必要）、または期限切れ', 'ファイルの中身を表示するには、ブラウザでサインインしてください', 'unauthorized'),
      403: rdmError(
        'API キーでは呼べない（`rdm_token_required`）、別プロジェクトのファイル（`other_project`）、または RDM 上の権限がない',
        'このファイルはこのプロジェクトのものではないため、表示できません',
        'other_project'
      ),
      404: RDM_ERRORS[404],
      413: rdmError('大きすぎる', 'ファイルが大きすぎるため（20 MB まで）、縮小表示できません。「RDM で開く」から開いてください', 'too_large'),
      415: rdmError('表示しない種類（SVG など）、または画像として読めない', 'SVG 画像は、安全のため HistAct では表示しません。「RDM で開く」から開いてください', 'unsupported_type'),
      502: rdmError('RDM でエラー、または RDM 以外への転送（`redirect_refused`）', 'GakuNin RDM がファイルを RDM 以外の場所へ転送しようとしたため、取得を止めました', 'redirect_refused'),
      504: rdmError('RDM から応答がない', 'GakuNin RDM から応答がありませんでした。少し時間をおいてもう一度お試しください。続くときは管理者に連絡してください', 'timeout'),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: `${base}/files/{fileId}`,
    tags: [TAG],
    summary: 'RDM のファイルを削除 / Delete a file in RDM storage',
    description:
      'プロジェクトの GakuNin RDM 保存場所から、ファイルを**完全に削除**します（RDM の osfstorage にごみ箱はありません）。**ブラウザのセッションが必要です**。\n\n' +
      '記録に添付されているファイルは 409 `file_in_use`（添付している記録の一覧つき）で拒否します。' +
      ' `force=1` を付けると、先にそれらの記録から添付を外してから削除します（外す前の状態は各記録の履歴に残ります）。' +
      ' 削除後、このファイルの「添付ファイル」リソースは削除済みになります。フォルダは削除できません。',
    security: SESSION,
    request: {
      params: z.object({ id: ProjectIdParam, fileId: z.string().openapi({ param: { name: 'fileId', in: 'path' }, example: EXAMPLE_FILE_ID }) }),
      query: z.object({ force: z.enum(['1']).optional().openapi({ description: '添付している記録から外したうえで削除する' }) }),
    },
    responses: {
      200: json(
        '削除した',
        z.object({
          deleted: z.object({ fileId: z.string(), name: z.string().nullable() }),
          mediaResourceId: z.string().nullable().openapi({ description: '削除済みにした添付ファイルのリソース ID（未登録なら null）' }),
          detachedFrom: z.array(z.string()).openapi({ description: '添付を外した記録の ID' }),
        })
      ),
      400: rdmError('フォルダ / 別プロジェクトのファイル', 'フォルダは削除できません。ファイルを選んでください', 'not_a_file'),
      409: rdmError('記録に添付されている（force=1 で外してから削除）', 'このファイルは 1 件の記録に添付されています。先に添付を外すか、外したうえで削除してください（force=1）', 'file_in_use'),
      ...Object.fromEntries(Object.entries(RDM_ERRORS).filter(([k]) => k !== '400' && k !== '409')),
    },
  });

  registry.registerPath({
    method: 'post',
    path: `${base}/attachments`,
    tags: [TAG],
    summary: 'RDM ファイルを登録 / Register an RDM file as a MediaObject',
    description:
      'GakuNin RDM のファイルを、HistAct のリソース（`schema:MediaObject`、kind は entity）として登録します。' +
      ' 値は rdfs:label・schema:name（ファイル名）、schema:contentUrl（RDM の画面 URL）、schema:encodingFormat（MIME、拡張子から推定）、' +
      'schema:contentSize（xsd:integer）、schema:dateModified、dcterms:identifier（RDM のファイル ID）、schema:isPartOf（プロジェクトの IRI）です。\n\n' +
      '同じファイル（schema:contentUrl が同じ）が既に登録されていれば、新しく作らずにそれを返します（200）。新規なら 201。\n\n' +
      `記録（史料など）とファイルを結び付けるには、記録を \`PUT /api/projects/{id}/resources/{resourceId}\` で更新し、\`${ASSOCIATED_MEDIA}\` にこのリソースの uri を加えます（既存の値も含めて送ります）。` +
      ' この結び付けは API キーでも行えます。\n\n' +
      'ファイル情報を RDM に問い合わせるため、**この操作はブラウザのセッションが必要です**。' +
      KEY_WITH_RDM_TOKEN_NOTE,
    security: SESSION_OR_KEY_WITH_RDM_TOKEN,
    request: {
      params: z.object({ id: ProjectIdParam }),
      headers: RdmTokenHeader,
      body: {
        required: true,
        content: {
          'application/json': {
            schema: z
              .object({ fileId: z.string().openapi({ description: 'RDM のファイル ID。アップロード応答の `osfstorage/<id>` の形も受け付けます' }) })
              .openapi('AttachRequest'),
            example: { fileId: EXAMPLE_FILE_ID },
          },
        },
      },
    },
    responses: {
      201: json('登録しました', z.object({ resource: Resource, created: z.literal(true) })),
      200: json('登録済みのものを返しました', z.object({ resource: Resource, created: z.literal(false) })),
      400: rdmError('fileId がない / フォルダ / 別プロジェクトのファイル', 'フォルダは添付できません。ファイルを選んでください', 'not_a_file'),
      ...RDM_ERRORS,
    },
  });

  registry.registerPath({
    method: 'get',
    path: `${base}/attachments`,
    tags: [TAG],
    summary: '記録の添付ファイル / Files attached to a record',
    description: `記録の \`${ASSOCIATED_MEDIA}\` が指すファイルを、保存順に返します。RDM には問い合わせません。`,
    request: {
      params: z.object({ id: ProjectIdParam }),
      query: z.object({ resourceId: z.string().openapi({ description: '記録のリソース ID' }) }),
    },
    responses: {
      200: json('一覧', z.object({ data: z.array(Attachment), count: z.number().int() }), {
        data: [
          {
            id: '9d1f7a52-2c1b-4f0e-8a3d-6b5c4e3f2a10',
            uri: EXAMPLE_MEDIA_URI,
            name: '宗門人別改帳_001.jpg',
            contentUrl: `https://rdm.nii.ac.jp/${EXAMPLE_PROJECT}/files/osfstorage/${EXAMPLE_FILE_ID}`,
            encodingFormat: 'image/jpeg',
            contentSize: 482113,
            dateModified: '2026-09-13T01:02:03.000000Z',
            fileId: EXAMPLE_FILE_ID,
          },
        ],
        count: 1,
      }),
      400: rdmError('resourceId がない', 'resourceId（ファイルを添付した記録の ID）を指定してください'),
      404: rdmError('記録が見つかりません', 'リソースが見つかりません'),
    },
  });
}
