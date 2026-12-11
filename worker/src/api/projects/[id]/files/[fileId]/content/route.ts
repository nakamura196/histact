/**
 * GET /api/projects/:id/files/:fileId/content?variant=thumb|full
 *   Bytes of an attached file, fetched from GakuNin RDM with the signed-in
 *   user's RDM token (so browser session only; anonymous 401, API key 403).
 *   - thumb: JPEG/PNG/GIF/WebP up to 20 MB, returned as a small WebP (or the
 *     original when sharp is unavailable).
 *   - full:  the same images for the enlarged view (re-encoded above 4 MB),
 *     or a PDF as a download (Content-Disposition: attachment).
 *   SVG and every other type: 415. Files of another project: 403.
 *   See src/lib/attachments/content.ts.
 */
import { authorizeProjectRead, requireAccessToken, unauthorizedResponse } from '@/lib/auth-helper';
import { CONTENT_TIMEOUT_MS, contentErrorResponse, serveFileContent, type ContentVariant } from '@/lib/attachments/content';
import { normalizeRdmFileId } from '@/lib/attachments/model';
import { createRdmClient } from '@/lib/rdm/client';
import { isValidProjectId } from '@/lib/store/access';
import type { RdmFileLike } from '@/lib/store/attachments';

export const dynamic = 'force-dynamic';

const noStore = (res: Response) => {
  res.headers.set('Cache-Control', 'no-store');
  return res;
};

export async function GET(request: Request, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const { id: projectId, fileId: rawId } = await params;
  const variantParam = new URL(request.url).searchParams.get('variant') ?? 'thumb';
  if (variantParam !== 'thumb' && variantParam !== 'full') {
    return noStore(Response.json({ error: 'variant は thumb か full を指定してください', code: 'bad_request' }, { status: 400 }));
  }
  const variant: ContentVariant = variantParam;
  if (!isValidProjectId(projectId)) return noStore(Response.json({ error: 'projectId が不正です', code: 'bad_request' }, { status: 400 }));

  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return noStore(read.response);
  // Public projects are readable anonymously, but the bytes need an RDM token.
  if (!read.user) return noStore(unauthorizedResponse('ファイルの中身を表示するには、ブラウザでサインインしてください'));
  const token = requireAccessToken(read.user);
  if (!token.ok) return noStore(token.response);

  const fileId = normalizeRdmFileId(rawId);
  if (!fileId) return noStore(Response.json({ error: 'fileId（GakuNin RDM のファイル ID）が不正です', code: 'bad_request' }, { status: 400 }));

  const rdm = createRdmClient({ accessToken: token.accessToken, timeoutMs: CONTENT_TIMEOUT_MS[variant] });
  try {
    const file = (await rdm.getFile(fileId)) as RdmFileLike;
    return await serveFileContent({ projectId, file, variant, rdm });
  } catch (err) {
    return contentErrorResponse(err);
  }
}
