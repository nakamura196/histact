import { authFailureResponse, authorizeProjectRead } from '@/lib/auth-helper';
import { RdmError, createRdmClient, rdmNodeHtmlUrl } from '@/lib/rdm/client';
import { jsonError } from '@/lib/store/http';

export const dynamic = 'force-dynamic';

const RDM_FAILED = 'GakuNin RDM から参加者一覧を取得できませんでした。';
/** Why, in words that do not blame the reader (N-13): login expired → sign in again; RDM unreachable → try later. */
function contributorsFailed(err: unknown): string {
  if (err instanceof RdmError && err.code === 'token_expired') return `${RDM_FAILED}GakuNin RDM のサインインの有効期限が切れています。サインインし直してから、もう一度お試しください。`;
  if (err instanceof RdmError && err.code === 'forbidden') return `${RDM_FAILED}このプロジェクトの参加者を見る権限が GakuNin RDM 上にありません。`;
  return `${RDM_FAILED}GakuNin RDM に接続できなかったか、RDM 側で問題が起きています。少し時間をおいてもう一度お試しください。続くときは管理者に連絡してください。`;
}

/**
 * GET /api/projects/{id}/convert/participants
 *
 * Participants of the project on GakuNin RDM, for the 「Excel から取り込む」 template
 * (built in the browser or by `hisrepo excel template`; src/lib/excel/template.ts).
 * Read from RDM with a browser session; API-key callers get an empty list.
 *
 * 200 { participants: Array<{ name, id, permission, page }> }   page = the user's RDM page
 * 401 not signed in (or { code: "token_expired" }); 502 { error, code: "rdm_contributors" }
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  if (!/^[a-z0-9]{3,20}$/i.test(projectId)) return jsonError(400, 'projectId が不正です');
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const user = read.user;
  if (!user) return authFailureResponse('missing');
  if (!user.accessToken) return Response.json({ participants: [] });

  try {
    const res = await createRdmClient({ accessToken: user.accessToken }).listContributors(projectId, { perPage: 100 });
    return Response.json({
      participants: res.data.map((c) => {
        const u = c.embeds?.users?.data;
        const id = u?.id ?? '';
        return { name: u?.attributes?.full_name || c.attributes.unregistered_contributor || '', id, permission: c.attributes.permission, page: id ? rdmNodeHtmlUrl(id) : '' };
      }),
    });
  } catch (err) {
    console.error('convert/participants: contributors failed', err);
    const expired = err instanceof RdmError && err.code === 'token_expired';
    return jsonError(expired ? 401 : 502, contributorsFailed(err), { code: expired ? 'token_expired' : 'rdm_contributors' });
  }
}
