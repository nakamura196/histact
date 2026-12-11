/**
 * Browser side of import / export: the pages parse and write files locally and
 * talk to the API in small JSON requests (see src/lib/import/batches.ts).
 * Uses the session cookie (same-origin fetch).
 */
import type { ExistingRecord } from '@/lib/excel/workbook';
import type { CsvInput } from '@/lib/rdf/csv';
import { importInBatches, type ImportBatch, type ImportResponse } from '@/lib/import/batches';
import type { ParsedSubject } from '@/lib/rdf/serialize';

async function json<T>(res: Response, fallback: string): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((data as { error?: string }).error || fallback), { status: res.status });
  return data as T;
}

/** Send parsed subjects to POST …/rdf/import in batches; returns the merged answer. */
export function importSubjects(
  projectId: string,
  subjects: ParsedSubject[],
  opts: { dryRun: boolean; failed: string; onProgress?: (done: number, total: number) => void }
): Promise<ImportResponse> {
  const post = async (batch: ImportBatch, dryRun: boolean) =>
    json<ImportResponse>(
      await fetch(`/api/projects/${projectId}/rdf/import${dryRun ? '?dryRun=1' : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
      }),
      opts.failed
    );
  return importInBatches(subjects, post, opts);
}

/** All research-record titles of the project (GET …/convert/existing, paged). */
export async function fetchExisting(projectId: string, failed: string): Promise<ExistingRecord[]> {
  const out: ExistingRecord[] = [];
  let after: string | null = null;
  do {
    const qs: string = after ? `?after=${encodeURIComponent(after)}` : '';
    const page: { records: ExistingRecord[]; next: string | null } = await json(await fetch(`/api/projects/${projectId}/convert/existing${qs}`, { cache: 'no-store' }), failed);
    out.push(...page.records);
    after = page.next;
  } while (after);
  return out;
}

/** Every live resource of the project (GET …/rdf/subjects, paged), reporting how many were read. */
export async function fetchAllSubjects(projectId: string, failed: string, onProgress?: (read: number) => void): Promise<CsvInput[]> {
  const out: CsvInput[] = [];
  let after: string | null = null;
  do {
    const qs = new URLSearchParams({ limit: '1000', ...(after ? { after } : {}) });
    const page: { subjects: CsvInput[]; next: string | null } = await json(await fetch(`/api/projects/${projectId}/rdf/subjects?${qs}`, { cache: 'no-store' }), failed);
    out.push(...page.subjects);
    onProgress?.(out.length);
    after = page.next;
  } while (after);
  return out;
}

/** Save a Blob as a file download. */
export function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export { json as readJson };
