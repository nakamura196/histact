/**
 * Error messages for failed requests that never blame the reader (N-13).
 * Say which side could not be reached (HistAct or GakuNin RDM) and suggest
 * trying again; HTTP status numbers are not part of the sentence.
 *
 * Client-safe. The page language is read from <html lang>.
 */
const lang = () => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'ja');

const TEXT = {
  network: {
    ja: 'HistAct のサーバに接続できませんでした。少し時間をおいてもう一度お試しください。続くときは管理者に連絡してください。',
    en: 'Could not reach the HistAct server. Please try again in a moment. If this keeps happening, contact the administrator.',
  },
  server: {
    ja: 'HistAct で問題が起きたため、処理できませんでした。少し時間をおいてもう一度お試しください。続くときは管理者に連絡してください。',
    en: 'HistAct ran into a problem and could not finish. Please try again in a moment. If this keeps happening, contact the administrator.',
  },
  unauthorized: {
    ja: 'ログインの有効期限が切れました。サインインし直してください。',
    en: 'Your login has expired. Please sign in again.',
  },
  forbidden: { ja: 'この操作をする権限がありません。', en: 'You do not have permission for this.' },
  failed: { ja: 'うまくいきませんでした。もう一度お試しください。', en: 'That did not work. Please try again.' },
};

/** When fetch itself throws (HistAct could not be reached). */
export const networkErrorMessage = () => TEXT.network[lang()];

/**
 * Message for a failed response: the server's own explanation, else one by status.
 * A 401 always gets the sign-in-again sentence: the API's own 401 text is written
 * for API clients (「Authorization: Bearer <API キー> を指定してください」).
 */
export function statusErrorMessage(status: number, serverMessage?: string | null): string {
  const l = lang();
  if (status === 401) return TEXT.unauthorized[l];
  if (serverMessage) return serverMessage;
  if (status === 403) return TEXT.forbidden[l];
  if (status >= 500) return TEXT.server[l];
  return TEXT.failed[l];
}

/** Read `{ error }` from a failed response (if any) and build the message. */
export async function responseErrorMessage(res: Response): Promise<string> {
  const body = await res.json().catch(() => null);
  return statusErrorMessage(res.status, body && typeof body.error === 'string' ? body.error : null);
}
