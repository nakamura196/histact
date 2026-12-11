/**
 * UI routes for a project resource. The single place that knows URL shapes.
 * Client-safe (no DB access). Paths are locale-less; pass them to the
 * next-intl `Link` / `useRouter`.
 *
 *   activity / entity / agent  → /projects/{p}/{activities|entities|agents}/{id}   (canonical detail page)
 *   schema / other             → /projects/{p}/entities/{id}                       (same detail page, read-only)
 *   profile (sh:NodeShape)     → /projects/{p}/profiles/{id}/edit
 *   profile (property shape…)  → /projects/{p}/profiles                             (edited through its node shape)
 */
export type LinkKind = 'activity' | 'entity' | 'agent' | 'profile' | 'schema' | 'other';

export type LinkRef = { id: string; kind: LinkKind | string | null; types?: string[] | null };

const NODE_SHAPE = 'http://www.w3.org/ns/shacl#NodeShape';

export const DETAIL_SEGMENT = { activity: 'activities', entity: 'entities', agent: 'agents' } as const;
export type DetailKind = keyof typeof DETAIL_SEGMENT;

export const isDetailKind = (k: string | null | undefined): k is DetailKind =>
  k === 'activity' || k === 'entity' || k === 'agent';

const projectBase = (projectId: string) => `/projects/${projectId}`;

/** Only NodeShapes have an editor; property shapes are edited through their profile. */
function profileHref(projectId: string, r: LinkRef): string {
  return r.types?.includes(NODE_SHAPE) ? `${projectBase(projectId)}/profiles/${r.id}/edit` : `${projectBase(projectId)}/profiles`;
}

/** Project-relative path of a list/tree page, used as `?from=` so detail pages can link back to it. */
const FROM_RE = /^[a-z][a-z-]*(\/[^?#]*)?$/;
export const isSafeFrom = (from: string | null | undefined): from is string => !!from && FROM_RE.test(from) && !from.includes('..');

/** List page of a kind (activities / entities / agents). */
export function kindListHref(projectId: string, kind: DetailKind): string {
  return `${projectBase(projectId)}/${DETAIL_SEGMENT[kind]}`;
}

/**
 * Where clicking a resource goes. `from` (project-relative path such as
 * "activity-hierarchy/Collecting") is carried to the detail page for its back link.
 */
export function resourceHref(projectId: string, r: LinkRef, opts: { from?: string | null } = {}): string {
  if (r.kind === 'profile') return profileHref(projectId, r);
  const segment = isDetailKind(r.kind) ? DETAIL_SEGMENT[r.kind] : DETAIL_SEGMENT.entity;
  const href = `${projectBase(projectId)}/${segment}/${r.id}`;
  return isSafeFrom(opts.from) ? `${href}?from=${encodeURIComponent(opts.from)}` : href;
}

/** Edit page, or null for kinds that are not edited through the resource editor. */
export function resourceEditHref(projectId: string, r: LinkRef): string | null {
  if (r.kind === 'profile') return profileHref(projectId, r);
  return isDetailKind(r.kind) ? `${projectBase(projectId)}/${DETAIL_SEGMENT[r.kind]}/${r.id}/edit` : null;
}

export function resourceHistoryHref(projectId: string, r: Pick<LinkRef, 'id'>): string {
  return `${projectBase(projectId)}/resources/${r.id}/history`;
}

/**
 * Old browse detail URLs → the canonical detail page.
 *
 *   /projects/{p}/{activity|entity|agent}-hierarchy/{type}/{resourceId}  → /projects/{p}/{activities|entities|agents}/{resourceId}?from={…}-hierarchy/{type}
 *   /projects/{p}/entity/{resourceId}                                   → /projects/{p}/entities/{resourceId}
 *   …?uri=<IRI> (links minted before resource ids)                       → …/{localName}?uri=<IRI> (the detail page resolves it)
 *
 * The detail page itself corrects the kind segment once it knows the resource.
 */
export function legacyDetailHref(input: {
  projectId: string;
  kind: DetailKind;
  instanceId: string;
  uri?: string | string[] | null;
  /** Class segment of the hierarchy list the old URL was under (becomes the back link). */
  hierarchyType?: string | null;
}): string {
  const uri = Array.isArray(input.uri) ? input.uri[0] : input.uri;
  const qs = new URLSearchParams();
  if (uri) qs.set('uri', uri);
  if (input.hierarchyType) qs.set('from', `${input.kind}-hierarchy/${encodeURIComponent(decodeSegment(input.hierarchyType))}`);
  const q = qs.toString();
  return `/projects/${input.projectId}/${DETAIL_SEGMENT[input.kind]}/${encodeURIComponent(decodeSegment(input.instanceId))}${q ? `?${q}` : ''}`;
}

function decodeSegment(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}
