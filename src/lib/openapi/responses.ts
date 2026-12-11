import type { ResponseConfig } from '@asteasolutions/zod-to-openapi';
import type { ZodType } from 'zod';
import { ErrorBody } from './schemas';

const ERROR_DESCRIPTIONS: Record<number, { description: string; example: string }> = {
  400: { description: '入力が不正です', example: 'values は { 述語IRI: 文字列の配列 } の形で指定してください' },
  401: { description: '認証が必要です（API キーまたはブラウザのセッション）', example: '認証が必要です' },
  403: {
    description:
      '権限がありません。API キーでの書き込みは、同じユーザーが 7 日以内にブラウザでプロジェクトを開いて書き込み権限を確認済みである必要があります',
    example: '権限の確認期限が切れています。ブラウザでログインしてプロジェクトを開き直してください',
  },
  404: { description: '見つかりません', example: 'リソースが見つかりません' },
  409: {
    description: '版番号の競合。他の人が先に保存しました。GET で最新の version を取得してやり直してください',
    example: '他の人が先に保存しました。最新の内容を読み込み直してから編集してください',
  },
  502: { description: 'GakuNin RDM に権限を確認できませんでした', example: 'GakuNin RDM に権限を確認できませんでした。時間をおいて再度お試しください' },
};

export function errors(...codes: number[]): Record<string, ResponseConfig> {
  return Object.fromEntries(
    codes.map((code) => {
      const d = ERROR_DESCRIPTIONS[code] ?? { description: `HTTP ${code}`, example: `HTTP ${code}` };
      const example: Record<string, unknown> = { error: d.example };
      if (code === 409) example.currentVersion = 4;
      return [String(code), { description: d.description, content: { 'application/json': { schema: ErrorBody, example } } }];
    })
  );
}

export function json(description: string, schema: ZodType, example?: unknown): ResponseConfig {
  return { description, content: { 'application/json': { schema, ...(example === undefined ? {} : { example }) } } };
}

/**
 * Error responses of every operation that reads a project's data (applied to
 * all GET /api/projects/{id}/… operations in index.ts).
 */
export const READ_ERRORS: Record<string, ResponseConfig> = {
  401: {
    description:
      '非公開プロジェクトを、ログインせず（API キーもなしで）読もうとしました。`code`: unauthorized。' +
      'ほかに session_expired / token_expired（ログインの期限切れ）、invalid_api_key（キーが無効）',
    content: {
      'application/json': {
        schema: ErrorBody,
        example: { error: 'このプロジェクトは非公開です。ログインするか API キーを指定してください', code: 'unauthorized' },
      },
    },
  },
  403: {
    description:
      'このプロジェクトを GakuNin RDM で見られないユーザーです（`code`: access_forbidden）。' +
      'API キーでは、同じユーザーが 30 日以内にブラウザでプロジェクトを開いて閲覧権限を確認済みである必要があります',
    content: {
      'application/json': {
        schema: ErrorBody,
        example: { error: 'このプロジェクトを見る権限がありません', code: 'access_forbidden' },
      },
    },
  },
  502: {
    description: 'GakuNin RDM に公開状態・権限を確認できませんでした（`code`: rdm_unavailable）',
    content: {
      'application/json': {
        schema: ErrorBody,
        example: { error: 'GakuNin RDM に公開状態を確認できませんでした。時間をおいて再度お試しください', code: 'rdm_unavailable' },
      },
    },
  },
};

/**
 * Security of read operations: API key, browser session, or none — anonymous
 * callers can read projects that are public on GakuNin RDM.
 */
export const READ_AUTH: Array<Record<string, string[]>> = [{ bearerApiKey: [] }, { sessionCookie: [] }, {}];

/** Security requirement: API key (Bearer) or browser session cookie. */
export const AUTH: Array<Record<string, string[]>> = [{ bearerApiKey: [] }, { sessionCookie: [] }];

/** Marks an operation whose route handler is not merged yet. */
export const PLANNED = { 'x-hisrepo-status': 'planned' } as const;
