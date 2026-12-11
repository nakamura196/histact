/**
 * Server side of file attachments (see src/lib/attachments/model.ts).
 * One schema:MediaObject resource per RDM file, found again by schema:contentUrl.
 */
import { Prisma } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '@/lib/db';
import {
  ASSOCIATED_MEDIA,
  CONTENT_SIZE,
  CONTENT_URL,
  DATE_MODIFIED,
  DCTERMS_IDENTIFIER,
  ENCODING_FORMAT,
  IS_PART_OF,
  MEDIA_OBJECT,
  SCHEMA_NAME,
  associatedMediaUris,
  attachmentFromResource,
  mimeFromName,
  type Attachment,
} from '@/lib/attachments/model';
import { RDM_WEB_BASE } from '@/lib/rdm/client';
import { NS, RDFS_LABEL, XSD_DATETIME, literal, projectGraphUri, uri, type Props } from '@/lib/rdf/terms';
import { classify, derivedColumns } from '@/lib/store/classify';
import { stampTimestamps } from '@/lib/store/form-values';
import { getResourceById, getResourcesByUris, listReferencing, softDeleteResource, updateResource, type ResourceRow } from '@/lib/store/resources';
import type { OSFFile } from '@/types/osf';

/** The parts of an RDM v2 file record used here. */
type NodeRel = { links?: { related?: { href?: string } }; data?: { id?: string } };
export type RdmFileLike = Pick<OSFFile, 'id' | 'attributes' | 'links'> & {
  /** `node` (older OSF) or `target` (newer OSF) points at the project. */
  relationships?: { node?: NodeRel; target?: NodeRel } & Record<string, unknown>;
};

/** Page of the file in the RDM web UI (links.html; built from the path when RDM omits it). */
export function rdmFileHtmlUrl(projectId: string, file: RdmFileLike): string {
  if (file.links?.html) return file.links.html;
  const path = file.attributes.path?.startsWith('/') ? file.attributes.path : `/${file.id}`;
  return `${RDM_WEB_BASE}/${projectId}/files/${file.attributes.provider}${path}`;
}

/** Node id the file belongs to, when RDM says so. */
export function rdmFileNodeId(file: RdmFileLike): string | null {
  for (const rel of [file.relationships?.node, file.relationships?.target]) {
    if (rel?.data?.id) return rel.data.id;
    const m = /\/nodes\/([A-Za-z0-9]+)\/?$/.exec(rel?.links?.related?.href ?? '');
    if (m) return m[1];
  }
  return null;
}

/** Project id in a WaterButler link (`…/v1/resources/<id>/providers/…`), or null. */
export function waterButlerResourceId(link: string | null | undefined): string | null {
  const m = /\/resources\/([A-Za-z0-9]+)\/providers\//.exec(link ?? '');
  return m ? m[1] : null;
}

export function mediaPropsFromRdmFile(projectId: string, file: RdmFileLike): Props {
  const name = file.attributes.name;
  const props: Props = {
    [RDFS_LABEL]: [literal(name)],
    [SCHEMA_NAME]: [literal(name)],
    [CONTENT_URL]: [uri(rdmFileHtmlUrl(projectId, file))],
    [DCTERMS_IDENTIFIER]: [literal(file.id)],
    [IS_PART_OF]: [uri(projectGraphUri(projectId))],
  };
  const mime = mimeFromName(name);
  if (mime) props[ENCODING_FORMAT] = [literal(mime)];
  if (typeof file.attributes.size === 'number') props[CONTENT_SIZE] = [literal(String(file.attributes.size), `${NS.xsd}integer`)];
  if (file.attributes.date_modified) props[DATE_MODIFIED] = [literal(file.attributes.date_modified, XSD_DATETIME)];
  return props;
}

export async function findMediaByContentUrl(projectId: string, contentUrl: string, db: Prisma.TransactionClient = prisma) {
  const rows = await db.resource.findMany({ where: { projectId, deletedAt: null, types: { has: MEDIA_OBJECT } } });
  return rows.find((r) => ((r.props as Props)[CONTENT_URL] ?? []).some((t) => t.value === contentUrl)) ?? null;
}

/**
 * Find or create the MediaObject of an RDM file. Serialised per contentUrl with
 * a transaction-scoped advisory lock so that two clicks do not create two resources.
 */
export async function attachRdmFile(input: { projectId: string; file: RdmFileLike; userId: string }): Promise<{ resource: ResourceRow; created: boolean }> {
  const { projectId, file, userId } = input;
  const props = stampTimestamps(mediaPropsFromRdmFile(projectId, file), { created: true });
  const contentUrl = props[CONTENT_URL][0].value;
  const types = [MEDIA_OBJECT];
  await prisma.project.upsert({ where: { id: projectId }, create: { id: projectId, graphUri: projectGraphUri(projectId) }, update: {} });

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`attach|${projectId}|${contentUrl}`}))`;
    const existing = await findMediaByContentUrl(projectId, contentUrl, tx);
    if (existing) return { resource: { ...existing, props: existing.props as Props }, created: false };
    const id = uuidv4();
    const r = await tx.resource.create({
      data: {
        id,
        projectId,
        uri: `${projectGraphUri(projectId)}entities/${id}`,
        kind: classify(types),
        types,
        props: props as Prisma.InputJsonValue,
        ...derivedColumns(props),
        createdBy: userId,
        updatedBy: userId,
      },
    });
    return { resource: { ...r, props: r.props as Props }, created: true };
  });
}

/** Files attached to a record, in stored order. Null when the record does not exist. */
export async function listAttachments(projectId: string, resourceId: string): Promise<Attachment[] | null> {
  const record = await getResourceById(projectId, resourceId);
  if (!record) return null;
  const uris = associatedMediaUris(record.props);
  const found = await getResourcesByUris(projectId, uris);
  return uris.map((u) => {
    const r = found.get(u);
    return r ? attachmentFromResource(r) : attachmentFromResource({ id: null, uri: u, props: {} });
  });
}

/**
 * Before deleting an RDM file: its MediaObject resource (if registered) and the
 * records that attach it via schema:associatedMedia.
 */
export async function attachmentUsage(projectId: string, file: RdmFileLike) {
  const media = await findMediaByContentUrl(projectId, rdmFileHtmlUrl(projectId, file));
  if (!media || media.deletedAt) return { media: null, records: [] as ResourceRow[] };
  const records = (await listReferencing(projectId, media.uri)).filter((r) =>
    (r.props[ASSOCIATED_MEDIA] ?? []).some((t) => t.value === media.uri)
  );
  return { media, records };
}

/** After the RDM file is gone: unlink it from records and mark its MediaObject deleted (history is kept). */
export async function forgetDeletedRdmFile(projectId: string, file: RdmFileLike, userId: string) {
  const { media, records } = await attachmentUsage(projectId, file);
  const detachedFrom: string[] = [];
  for (const r of records) {
    const props: Props = { ...r.props, [ASSOCIATED_MEDIA]: (r.props[ASSOCIATED_MEDIA] ?? []).filter((t) => t.value !== media!.uri) };
    if (props[ASSOCIATED_MEDIA].length === 0) delete props[ASSOCIATED_MEDIA];
    await updateResource({ projectId, id: r.id, expectedVersion: r.version, types: r.types, props, userId });
    detachedFrom.push(r.id);
  }
  if (media) await softDeleteResource({ projectId, id: media.id, userId });
  return { mediaResourceId: media?.id ?? null, detachedFrom };
}
