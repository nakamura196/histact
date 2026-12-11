/**
 * Sending parsed RDF to POST /api/projects/{id}/rdf/import in batches, and
 * adding the per-batch answers up into one, as if the file had been sent at
 * once. Shared by the browser (取り込み and Excel pages) and the CLI.
 *
 * Why batches: on Cloudflare Workers each request has a small CPU budget, so
 * the API never parses or diffs a whole file in one request. Every batch is
 * idempotent (graph union), so a failed import can be resumed by sending all
 * batches again.
 */
import { countTriples, type ParsedSubject } from '@/lib/rdf/serialize';
import { NS } from '@/lib/rdf/terms';

export const IMPORT_BATCH_LIMITS = {
  /** Request body limit of one batch. */
  maxBytes: 4 * 1024 * 1024,
  maxSubjects: 500,
  maxContext: 5000,
} as const;

/** What a client puts in one batch (well below the limits, so one request stays cheap). */
const TARGET_SUBJECTS = 200;
const TARGET_BYTES = 1024 * 1024;

export type KindCounts = { created: number; updated: number; unchanged: number };

export type PreviewSubject = {
  uri: string;
  kind: string;
  label: string | null;
  types: string[];
  addedTriples: number;
  restored?: boolean;
};

export type ImportResponse = {
  dryRun: boolean;
  projectId: string;
  graphUri: string;
  input: { subjects: number; triples: number };
  stats: { subjects: number; created: number; updated: number; unchanged: number; reclassified: number };
  preview: {
    byKind: Record<string, KindCounts>;
    /** Entities by group (史料・成果物 / 場所・所蔵機関 / 添付ファイル); absent in older responses. */
    entityGroups?: Partial<Record<'source' | 'place' | 'file', KindCounts>>;
    addedTriples: number;
    created: PreviewSubject[];
    updated: PreviewSubject[];
    truncated: { created: number; updated: number };
  };
};

export type ImportBatch = { subjects: ParsedSubject[]; context?: ParsedSubject[] };

/**
 * Split subjects into batches. Class declarations (rdfs:subClassOf) go first and
 * are also sent as `context` with every other batch, so records are classified
 * the same way whichever batch they land in.
 */
export function makeBatches(subjects: ParsedSubject[], opts: { maxSubjects?: number; maxBytes?: number } = {}): ImportBatch[] {
  const maxSubjects = Math.min(opts.maxSubjects ?? TARGET_SUBJECTS, IMPORT_BATCH_LIMITS.maxSubjects);
  const maxBytes = opts.maxBytes ?? TARGET_BYTES;
  const declares = (s: ParsedSubject) => Boolean(s.props[`${NS.rdfs}subClassOf`]?.length);
  const classes = subjects.filter(declares);
  const ordered = [...classes, ...subjects.filter((s) => !declares(s))];
  const context = classes.length > IMPORT_BATCH_LIMITS.maxContext ? classes.slice(0, IMPORT_BATCH_LIMITS.maxContext) : classes;

  const batches: ImportBatch[] = [];
  let current: ParsedSubject[] = [];
  let bytes = 0;
  const flush = () => {
    if (!current.length) return;
    batches.push(context.length ? { subjects: current, context } : { subjects: current });
    current = [];
    bytes = 0;
  };
  for (const s of ordered) {
    const size = JSON.stringify(s).length * 2; // UTF-16 length × 2 ≥ UTF-8 bytes for any text
    if (current.length && (current.length >= maxSubjects || bytes + size > maxBytes)) flush();
    current.push(s);
    bytes += size;
  }
  flush();
  return batches;
}

function addCounts(a: KindCounts | undefined, b: KindCounts | undefined): KindCounts {
  return {
    created: (a?.created ?? 0) + (b?.created ?? 0),
    updated: (a?.updated ?? 0) + (b?.updated ?? 0),
    unchanged: (a?.unchanged ?? 0) + (b?.unchanged ?? 0),
  };
}

const SAMPLE = 20;

/** Add the answers of all batches up into one response of the same shape. */
export function mergeResponses(parts: ImportResponse[]): ImportResponse {
  if (!parts.length) throw new Error('mergeResponses: no batches');
  const [first] = parts;
  const out: ImportResponse = {
    dryRun: first.dryRun,
    projectId: first.projectId,
    graphUri: first.graphUri,
    input: { subjects: 0, triples: 0 },
    stats: { subjects: 0, created: 0, updated: 0, unchanged: 0, reclassified: 0 },
    preview: { byKind: {}, entityGroups: {}, addedTriples: 0, created: [], updated: [], truncated: { created: 0, updated: 0 } },
  };
  for (const r of parts) {
    out.input.subjects += r.input.subjects;
    out.input.triples += r.input.triples;
    out.stats.subjects += r.stats.subjects;
    out.stats.created += r.stats.created;
    out.stats.updated += r.stats.updated;
    out.stats.unchanged += r.stats.unchanged;
    // A dry run commits nothing, so each batch sees the same records to reclassify: count them once.
    out.stats.reclassified = r.dryRun ? Math.max(out.stats.reclassified, r.stats.reclassified) : out.stats.reclassified + r.stats.reclassified;
    const p = r.preview;
    for (const [k, v] of Object.entries(p.byKind)) out.preview.byKind[k] = addCounts(out.preview.byKind[k], v);
    for (const [k, v] of Object.entries(p.entityGroups ?? {}) as Array<['source' | 'place' | 'file', KindCounts]>) {
      out.preview.entityGroups![k] = addCounts(out.preview.entityGroups![k], v);
    }
    out.preview.addedTriples += p.addedTriples;
    for (const key of ['created', 'updated'] as const) {
      const room = SAMPLE - out.preview[key].length;
      out.preview[key].push(...p[key].slice(0, Math.max(room, 0)));
      out.preview.truncated[key] += p.truncated[key] + Math.max(p[key].length - Math.max(room, 0), 0);
    }
  }
  return out;
}

/**
 * Send every batch in order with `post` (which performs one request and throws
 * on an error answer), reporting progress, and return the merged answer.
 */
export async function importInBatches(
  subjects: ParsedSubject[],
  post: (batch: ImportBatch, dryRun: boolean) => Promise<ImportResponse>,
  opts: { dryRun: boolean; onProgress?: (done: number, total: number) => void; maxSubjects?: number }
): Promise<ImportResponse> {
  const batches = makeBatches(subjects, { maxSubjects: opts.maxSubjects });
  const parts: ImportResponse[] = [];
  opts.onProgress?.(0, batches.length);
  for (const batch of batches) {
    parts.push(await post(batch, opts.dryRun));
    opts.onProgress?.(parts.length, batches.length);
  }
  return mergeResponses(parts);
}

export { countTriples };
