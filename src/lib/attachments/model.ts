/**
 * Files attached to a record. Client-safe (no DB access).
 *
 * The bytes stay in GakuNin RDM. HistAct keeps one `schema:MediaObject`
 * resource per RDM file (identified by its RDM web page, `schema:contentUrl`)
 * and a record points at it with `schema:associatedMedia`.
 */
import { NS, type Props, type RdfTerm } from '@/lib/rdf/terms';

export const MEDIA_OBJECT = `${NS.schema}MediaObject`;
export const ASSOCIATED_MEDIA = `${NS.schema}associatedMedia`;
export const CONTENT_URL = `${NS.schema}contentUrl`;
export const ENCODING_FORMAT = `${NS.schema}encodingFormat`;
export const CONTENT_SIZE = `${NS.schema}contentSize`;
export const DATE_MODIFIED = `${NS.schema}dateModified`;
export const IS_PART_OF = `${NS.schema}isPartOf`;
export const SCHEMA_NAME = `${NS.schema}name`;
export const DCTERMS_IDENTIFIER = `${NS.dcterms}identifier`;

/**
 * RDM file id from what callers have at hand: a v2 file id (`6aa6d7…`), a
 * WaterButler upload response id (`osfstorage/6aa6d7…`) or path (`/6aa6d7…`).
 * Returns null when nothing usable is left.
 */
export function normalizeRdmFileId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const id = raw.trim().replace(/\/+$/, '').split('/').pop() ?? '';
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  jp2: 'image/jp2',
  heic: 'image/heic',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  xml: 'application/xml',
  json: 'application/json',
  ttl: 'text/turtle',
  html: 'text/html',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
};

/** MIME type guessed from the file name (RDM does not report one), or null. */
export function mimeFromName(name: string): string | null {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? (MIME_BY_EXT[m[1].toLowerCase()] ?? null) : null;
}

/**
 * Image types HistAct previews (thumbnails and the enlarged view). SVG is
 * deliberately missing: it can carry scripts. TIFF / JPEG 2000 / HEIC are not
 * shown by most browsers.
 */
export const PREVIEW_IMAGE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

/** Whether the file gets a thumbnail (by its MIME type, or its name when unknown). */
export function isPreviewableImage(mime: string | null | undefined, name?: string | null): boolean {
  const type = mime || (name ? mimeFromName(name) : null);
  return !!type && PREVIEW_IMAGE_TYPES.includes(type);
}

/** Same-origin URL of a file's bytes (browser session only). */
export function fileContentUrl(projectId: string, fileId: string, variant: 'thumb' | 'full') {
  return `/api/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/content?variant=${variant}`;
}

export type FileCategory = 'image' | 'pdf' | 'text' | 'audio' | 'video' | 'other';

export function fileCategory(mime: string | null | undefined): FileCategory {
  if (!mime) return 'other';
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('text/') || mime === 'application/json' || mime === 'application/xml') return 'text';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  return 'other';
}

/** One attached file as the API returns it. */
export type Attachment = {
  /** HistAct resource id of the MediaObject (null when the IRI is not a resource of this project). */
  id: string | null;
  uri: string;
  name: string;
  /** Page of the file in GakuNin RDM. */
  contentUrl: string | null;
  encodingFormat: string | null;
  contentSize: number | null;
  dateModified: string | null;
  /** RDM file id. */
  fileId: string | null;
};

const first = (props: Props, p: string) => props[p]?.[0]?.value ?? null;

export function attachmentFromResource(r: { id: string | null; uri: string; label?: string | null; props: Props }): Attachment {
  const size = first(r.props, CONTENT_SIZE);
  return {
    id: r.id,
    uri: r.uri,
    name: first(r.props, SCHEMA_NAME) ?? r.label ?? first(r.props, `${NS.rdfs}label`) ?? r.uri,
    contentUrl: first(r.props, CONTENT_URL),
    encodingFormat: first(r.props, ENCODING_FORMAT),
    contentSize: size !== null && /^\d+$/.test(size) ? Number(size) : null,
    dateModified: first(r.props, DATE_MODIFIED),
    fileId: first(r.props, DCTERMS_IDENTIFIER),
  };
}

/** IRIs a record points at with schema:associatedMedia, in stored order. */
export function associatedMediaUris(props: Props): string[] {
  return (props[ASSOCIATED_MEDIA] ?? []).filter((t: RdfTerm) => t.type === 'uri').map((t) => t.value);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
