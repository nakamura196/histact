/**
 * Server side of file previews: fetch an attached file's bytes from GakuNin
 * RDM with the user's token and turn them into a safe HTTP response.
 * Used by GET /api/projects/:id/files/:fileId/content.
 *
 * Thumbnails are resized with sharp when it can be loaded. sharp is not a
 * dependency of HistAct and cannot load on Cloudflare Workers (wrangler.jsonc
 * aliases it to a stub), so it is loaded lazily and everything works without
 * it — the original image is sent instead and the browser scales it down.
 * In Node (scripts) it loads only if something else installed it.
 */
import { PREVIEW_IMAGE_TYPES, mimeFromName } from '@/lib/attachments/model';
import { RdmError, rdmErrorBody, type RdmClient } from '@/lib/rdm/client';
import { rdmFileNodeId, waterButlerResourceId, type RdmFileLike } from '@/lib/store/attachments';

export type ContentVariant = 'thumb' | 'full';

const MB = 1024 * 1024;
/** Largest original we fetch to make a thumbnail. */
export const THUMB_MAX_BYTES = 20 * MB;
/** Largest image we fetch for the enlarged view (it is read into memory). */
export const FULL_IMAGE_MAX_BYTES = 50 * MB;
/** Largest PDF we pass through. */
export const FULL_PDF_MAX_BYTES = 100 * MB;
/** Long edge of a thumbnail (displayed at up to ~160 CSS px, so 2x screens stay sharp). */
export const THUMB_EDGE = 360;
/** Enlarged images above this size are re-encoded to at most LARGE_EDGE px (hosting platforms cap response sizes). */
export const RESIZE_FULL_ABOVE_BYTES = 4 * MB;
export const LARGE_EDGE = 2560;
/** Refuse decompression bombs (sharp's own default is 268 megapixels). */
const MAX_INPUT_PIXELS = 100_000_000;

export const CONTENT_TIMEOUT_MS: Record<ContentVariant, number> = { thumb: 15_000, full: 60_000 };

type ContentErrorCode = 'bad_request' | 'not_a_file' | 'other_project' | 'unsupported_type' | 'too_large' | 'not_an_image';

export class ContentError extends Error {
  constructor(
    readonly status: number,
    readonly code: ContentErrorCode,
    message: string
  ) {
    super(message);
  }
}

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

/** JSON error for anything thrown while serving content (never cached). */
export function contentErrorResponse(err: unknown): Response {
  if (err instanceof ContentError) return Response.json({ error: err.message, code: err.code }, { status: err.status, headers: NO_STORE });
  if (err instanceof RdmError) return Response.json(rdmErrorBody(err), { status: err.status, headers: NO_STORE });
  console.error('file content:', err);
  return Response.json({ error: 'ファイルの取得に失敗しました', code: 'internal_error' }, { status: 500, headers: NO_STORE });
}

/** Sniff the image type from the first bytes; null when it is not one we preview. */
export function sniffImageType(buf: Uint8Array): string | null {
  const at = (i: number, bytes: number[]) => bytes.every((b, k) => buf[i + k] === b);
  if (at(0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (at(0, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'image/webp';
  return null;
}

/**
 * Checks that need only the RDM file record: a file (not a folder) of this
 * project, of a type allowed for the variant, not too large. Returns the MIME
 * type to serve.
 */
export function checkFileForContent(projectId: string, file: RdmFileLike, variant: ContentVariant): string {
  if (file.attributes?.kind !== 'file') throw new ContentError(400, 'not_a_file', 'フォルダは表示できません。ファイルを選んでください');
  const nodeId = rdmFileNodeId(file);
  const wbId = waterButlerResourceId((file.links as { download?: string } | undefined)?.download);
  // Both must agree when present, and at least one must be there: never serve a file we cannot place.
  if ((!nodeId && !wbId) || (nodeId && nodeId !== projectId) || (wbId && wbId !== projectId)) {
    throw new ContentError(403, 'other_project', 'このファイルはこのプロジェクトのものではないため、表示できません');
  }
  const mime = mimeFromName(file.attributes.name);
  if (mime === 'image/svg+xml') {
    throw new ContentError(415, 'unsupported_type', 'SVG 画像は、安全のため HistAct では表示しません。「RDM で開く」から開いてください');
  }
  const isImage = !!mime && PREVIEW_IMAGE_TYPES.includes(mime);
  const allowed = isImage || (variant === 'full' && mime === 'application/pdf');
  if (!mime || !allowed) {
    throw new ContentError(415, 'unsupported_type', 'この種類のファイルは HistAct では表示できません。「RDM で開く」から開いてください');
  }
  const limit = variant === 'thumb' ? THUMB_MAX_BYTES : isImage ? FULL_IMAGE_MAX_BYTES : FULL_PDF_MAX_BYTES;
  const size = typeof file.attributes.size === 'number' ? file.attributes.size : null;
  if (size !== null && size > limit) throw tooLarge(variant, limit);
  return mime;
}

function tooLarge(variant: ContentVariant, limit: number) {
  const what = variant === 'thumb' ? '縮小表示' : '表示';
  return new ContentError(413, 'too_large', `ファイルが大きすぎるため（${limit / MB} MB まで）、${what}できません。「RDM で開く」から開いてください`);
}

/** Read a response body into memory, stopping as soon as it exceeds `limit`. */
async function readLimited(res: Response, limit: number, variant: ContentVariant): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) {
    await res.body?.cancel().catch(() => undefined);
    throw tooLarge(variant, limit);
  }
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        throw tooLarge(variant, limit);
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof ContentError) throw err;
    const name = (err as { name?: string })?.name;
    if (name === 'TimeoutError' || name === 'AbortError') throw new RdmError('timeout', 504, 'GakuNin RDM からファイルを受け取っている途中で時間切れになりました');
    throw new RdmError('network', 502, 'GakuNin RDM からファイルを受け取っている途中で接続が切れました');
  }
  return Buffer.concat(chunks);
}

type SharpModule = typeof import('sharp').default;
let sharpLoader: Promise<SharpModule | null> | null = null;

/** sharp if it can be loaded here, otherwise null (always null on Workers). */
function loadSharp(): Promise<SharpModule | null> {
  sharpLoader ??= import('sharp')
    // sharp 0.35 ships an ES module with a default export; older builds were CommonJS.
    .then((m) => ((m as unknown as { default?: SharpModule }).default ?? (m as unknown as SharpModule)))
    .catch((err) => {
      console.warn('sharp is not available; previews are served unresized:', (err as Error)?.message);
      return null;
    });
  return sharpLoader;
}

async function resize(bytes: Buffer, edge: number): Promise<Buffer | null> {
  const sharp = await loadSharp();
  if (!sharp) return null;
  try {
    return await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, animated: false })
      .rotate() // honour EXIF orientation (photos taken with a phone)
      .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch (err) {
    // Broken or oversized image: say so rather than passing unchecked bytes on.
    console.warn('preview resize failed:', (err as Error)?.message);
    throw new ContentError(415, 'not_an_image', '画像として読み込めないため、表示できません。「RDM で開く」から開いてください');
  }
}

function dispositionName(name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

function successHeaders(type: string, disposition: string, length?: number): Headers {
  const h = new Headers({
    'Content-Type': type,
    'Content-Disposition': disposition,
    'Cache-Control': 'private, max-age=300',
    Vary: 'Cookie',
    'X-Content-Type-Options': 'nosniff',
    // If someone opens the URL directly, nothing in the response can run.
    'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
  });
  if (length !== undefined) h.set('Content-Length', String(length));
  return h;
}

/**
 * Fetch the file from RDM and build the response. `file` must come from
 * `rdm.getFile` with the same client (same user token).
 */
export async function serveFileContent(input: { projectId: string; file: RdmFileLike; variant: ContentVariant; rdm: RdmClient }): Promise<Response> {
  const { projectId, file, variant, rdm } = input;
  const mime = checkFileForContent(projectId, file, variant);
  const link = (file.links as { download?: string } | undefined)?.download;
  if (!link) throw new RdmError('forbidden', 403, 'このファイルは GakuNin RDM からダウンロードできません');
  const name = file.attributes.name;

  const res = await rdm.download(link);
  const upstreamType = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
  if (upstreamType === 'image/svg+xml' || upstreamType === 'text/html') {
    await res.body?.cancel().catch(() => undefined);
    throw new ContentError(415, 'unsupported_type', 'この種類のファイルは HistAct では表示できません。「RDM で開く」から開いてください');
  }

  if (mime === 'application/pdf') {
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > FULL_PDF_MAX_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      throw tooLarge(variant, FULL_PDF_MAX_BYTES);
    }
    // Streamed through; always a download, never rendered on our origin.
    return new Response(res.body, {
      status: 200,
      headers: successHeaders('application/pdf', `attachment; ${dispositionName(name)}`, Number.isFinite(declared) && declared > 0 ? declared : undefined),
    });
  }

  const limit = variant === 'thumb' ? THUMB_MAX_BYTES : FULL_IMAGE_MAX_BYTES;
  const bytes = await readLimited(res, limit, variant);
  // Trust the bytes, not the name or RDM's header: only real JPEG/PNG/GIF/WebP pass.
  const actual = sniffImageType(bytes);
  if (!actual) throw new ContentError(415, 'not_an_image', '画像として読み込めないため、表示できません。「RDM で開く」から開いてください');

  const shouldResize = variant === 'thumb' || bytes.length > RESIZE_FULL_ABOVE_BYTES;
  const resized = shouldResize ? await resize(bytes, variant === 'thumb' ? THUMB_EDGE : LARGE_EDGE) : null;
  const body = resized ?? bytes;
  const type = resized ? 'image/webp' : actual;
  const headers = successHeaders(type, `inline; ${dispositionName(name)}`, body.length);
  headers.set('X-HistAct-Preview', resized ? 'resized' : 'original');
  return new Response(new Uint8Array(body), { status: 200, headers });
}
