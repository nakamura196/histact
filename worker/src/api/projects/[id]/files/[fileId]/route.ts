/**
 * GET    /api/projects/:id/files/:fileId — RDM file metadata (proxied; not copied).
 * DELETE /api/projects/:id/files/:fileId — delete the file in RDM (see below).
 * Both require a browser session.
 */
import { authenticate, authFailureResponse, requireAccessToken } from '@/lib/auth-helper';
import { createRdmClient } from '@/lib/rdm/client';
import { rdmRouteError } from '@/lib/rdm/projects';
import { normalizeRdmFileId } from '@/lib/attachments/model';
import { assertCanWrite } from '@/lib/store/access';
import { attachmentUsage, forgetDeletedRdmFile, rdmFileNodeId, type RdmFileLike } from '@/lib/store/attachments';
import { jsonError } from '@/lib/store/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const token = requireAccessToken(auth.user);
  if (!token.ok) return token.response;
  const { fileId } = await params;
  try {
    return Response.json({ data: await createRdmClient({ accessToken: token.accessToken }).getFile(fileId) });
  } catch (err) {
    return rdmRouteError(err, 'ファイル詳細の取得');
  }
}

/**
 * DELETE /api/projects/:id/files/:fileId[?force=1]
 *   Permanently delete a file from the project's GakuNin RDM storage.
 *   - Browser session only (RDM checks the user's own permission).
 *   - If records attach the file, answers 409 {code:"file_in_use", records}
 *     unless force=1; with force the file is unlinked from those records first
 *     (their history keeps the old link).
 *   - The file's 添付ファイル record is marked deleted; RDM has no recycle bin.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const token = requireAccessToken(auth.user);
  if (!token.ok) return token.response;
  const { id: projectId, fileId: rawId } = await params;
  const access = await assertCanWrite(auth.user, projectId);
  if (!access.ok) return access.response;
  const fileId = normalizeRdmFileId(rawId);
  if (!fileId) return jsonError(400, 'fileId（GakuNin RDM のファイル ID）が不正です', { code: 'bad_request' });

  const rdm = createRdmClient({ accessToken: token.accessToken });
  let file: RdmFileLike;
  try {
    file = (await rdm.getFile(fileId)) as RdmFileLike;
  } catch (err) {
    return rdmRouteError(err, 'ファイル情報の取得');
  }
  if (file.attributes?.kind !== 'file') return jsonError(400, 'フォルダは削除できません。ファイルを選んでください', { code: 'not_a_file' });
  const nodeId = rdmFileNodeId(file);
  if (nodeId && nodeId !== projectId) return jsonError(400, 'このファイルは別の GakuNin RDM プロジェクトのものです', { code: 'other_project' });

  const force = new URL(request.url).searchParams.get('force') === '1';
  const usage = await attachmentUsage(projectId, file);
  if (usage.records.length > 0 && !force) {
    return jsonError(409, `このファイルは ${usage.records.length} 件の記録に添付されています。先に添付を外すか、外したうえで削除してください（force=1）`, {
      code: 'file_in_use',
      records: usage.records.map((r) => ({ id: r.id, kind: r.kind, label: r.label })),
    });
  }

  try {
    await rdm.deleteFile(fileId);
  } catch (err) {
    return rdmRouteError(err, 'ファイルの削除');
  }
  const { mediaResourceId, detachedFrom } = await forgetDeletedRdmFile(projectId, file, auth.user.id);
  return Response.json({ deleted: { fileId, name: file.attributes?.name ?? null }, mediaResourceId, detachedFrom });
}
