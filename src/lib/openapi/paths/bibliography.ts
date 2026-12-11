import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { AUTH, errors, json } from '../responses';
import { z } from '../zod';

const TAG = 'Bibliography';

const Bibliography = z
  .object({
    identifier: z.object({ type: z.enum(['doi', 'isbn']), value: z.string().openapi({ description: 'DOI はそのまま、ISBN は 13 桁にそろえた値' }) }),
    source: z.enum(['crossref', 'datacite', 'jalc', 'ndl', 'openlibrary', 'doi']).openapi({ description: 'どこから取ったか。DOI は登録機関、ISBN は国立国会図書館サーチ（ndl）か Open Library' }),
    kind: z.enum(['article', 'book', 'chapter', 'dataset', 'software', 'report', 'other']),
    title: z.string(),
    titleReading: z.string().optional().openapi({ description: 'タイトルのよみ（ひらがな）。国立国会図書館サーチのときだけ' }),
    authors: z.array(z.string()).openapi({ description: '著者・編者。目録に書かれた順' }),
    issued: z.string().optional().openapi({ description: '発行日。YYYY、YYYY-MM、YYYY-MM-DD のいずれか', example: '2021-06-01' }),
    containerTitle: z.string().optional().openapi({ description: '掲載誌（論文）、収録書（章）、シリーズ（本）' }),
    publisher: z.string().optional(),
    volume: z.string().optional(),
    issue: z.string().optional(),
    pages: z.string().optional().openapi({ description: '論文はページの範囲、本は総ページ数（NDL の書き方のまま）' }),
    doiUrl: z.string().optional().openapi({ example: 'https://doi.org/10.1093/llc/fqab040' }),
    isbn: z.string().optional(),
    url: z.string().optional().openapi({ description: 'DOI とは別のページがあるとき（NDL サーチの書誌ページなど）' }),
    version: z.string().optional(),
    language: z.string().optional(),
  })
  .openapi('Bibliography');

const BibFieldValues = z
  .object({
    field: z.string(),
    predicate: z.string().openapi({ description: '入れる先の述語（標準の「二次文献」の入力項目）' }),
    values: z.array(z.string()),
  })
  .openapi('BibFieldValues');

export function registerBibliographyPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: 'get',
    path: '/api/bibliography',
    tags: [TAG],
    summary: 'DOI・ISBN から書誌情報を引く / Look up a DOI or an ISBN',
    description:
      '記録の入力を助けるための読み取りです。何も保存しません。\n\n' +
      '- DOI: doi.org に登録機関を尋ね、JaLC なら JaLC の API、それ以外（Crossref、DataCite＝Zenodo など）は doi.org の CSL JSON から取ります\n' +
      '- ISBN: 国立国会図書館サーチ、見つからなければ Open Library\n' +
      '- `fields` は、標準の「二次文献」の入力項目のどこに何を入れるかの一覧です。画面はこれを空いている項目に入れます\n\n' +
      'ログインか API キーが要ります（外部サービスへの中継に使われないため）。',
    security: AUTH,
    request: {
      query: z.object({ id: z.string().openapi({ description: 'DOI（`10.…`、`doi:…`、`https://doi.org/…`）か ISBN（10 桁・13 桁、ハイフン可）', example: '10.1093/llc/fqab040' }) }),
    },
    responses: {
      200: json('書誌情報', z.object({ bibliography: Bibliography, fields: z.array(BibFieldValues) })),
      ...errors(400, 401, 404, 502),
    },
  });
}
