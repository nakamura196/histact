import { NS } from '@/lib/rdf/terms';
import { statusErrorMessage } from '@/lib/ui/errors';
import type { ClassNode, PredicateInfo } from '@/lib/store/classes';
import type { EditablePropertyShape, InstallStandardResult, ProfileDetail, ProfileSummary } from '@/lib/store/profiles';

export type { ClassNode, EditablePropertyShape, InstallStandardResult, PredicateInfo, ProfileDetail, ProfileSummary };

const PREFIXES: Array<[string, string]> = [
  ['hisrepo', NS.hisrepo],
  ['prov', NS.prov],
  ['schema', NS.schema],
  ['rdfs', NS.rdfs],
  ['rdf', NS.rdf],
  ['xsd', NS.xsd],
  ['sh', NS.sh],
  ['dcterms', NS.dcterms],
  ['dc', NS.dc],
  ['foaf', NS.foaf],
  ['skos', NS.skos],
  ['owl', NS.owl],
];

/** Compact an IRI for display ("hisrepo:Collecting"). */
export function shortIri(iri: string | null | undefined): string {
  if (!iri) return '';
  for (const [p, ns] of PREFIXES) if (iri.startsWith(ns) && iri.length > ns.length) return `${p}:${iri.slice(ns.length)}`;
  return iri;
}

export const IRI_NODE_KIND = `${NS.sh}IRI`;

export const CLASS_KINDS = ['activity', 'entity', 'agent'] as const;
export type ClassKindId = (typeof CLASS_KINDS)[number];

export async function readError(res: Response): Promise<{ message: string; fieldErrors: Array<{ path: string; message: string }>; currentVersion?: number }> {
  const body = await res.json().catch(() => ({}));
  return {
    // A 401 body is written for API clients (「Authorization: Bearer …」), so it is not shown.
    message: res.status === 401 ? statusErrorMessage(401) : (body?.error ?? (res.status === 403 ? 'この操作をする権限がありません' : `うまくいきませんでした（HTTP ${res.status}）`)),
    fieldErrors: Array.isArray(body?.fieldErrors) ? body.fieldErrors : [],
    currentVersion: body?.currentVersion,
  };
}
