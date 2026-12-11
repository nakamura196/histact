/**
 * Editor side of the 409 merge (U-19): read the latest saved version, find who
 * changed each field since the version the user loaded, and turn the user's
 * choices into form rows. The merge rule itself is src/lib/store/merge-values.ts.
 */
import type { Locale } from '@/lib/ui/glossary';
import { applyChoice, mergeField, mergeFields, type FieldMerge, type MergeChoice } from '@/lib/store/merge-values';
import { resourcesApi } from '../../lib/api';
import { mergedRows, rowMergeOptions, rowsFromProps, type FieldDef, type FormRows, type Row } from '../../lib/fields';
import type { ApiResource } from '../../lib/types';

/** Who saved a field's latest value, and when. */
export type SavedBy = { userId: string | null; at: string };

export type LatestVersion = {
  resource: ApiResource;
  /** Form rows of the latest saved version. */
  rows: FormRows;
  /** Per field path: the last change since the loaded version (fields nobody else touched are absent). */
  savedBy: Record<string, SavedBy>;
};

/**
 * Read the latest version. Who changed what comes from the revisions (a revision
 * with version v holds the content at v and names who made v+1); when they
 * cannot be read, every field is credited to the record's last update.
 */
export async function loadLatest(projectId: string, resourceId: string, baseVersion: number, fields: FieldDef[], locale: Locale): Promise<LatestVersion> {
  const [{ resource }, revisions] = await Promise.all([
    resourcesApi.get(projectId, resourceId),
    resourcesApi.revisions(projectId, resourceId).then(
      (r) => r.data,
      () => null
    ),
  ]);
  const rows = rowsFromProps(fields, resource.props, locale);
  const fallback: SavedBy = { userId: resource.updatedBy ?? null, at: resource.updatedAt };
  const savedBy: Record<string, SavedBy> = {};
  const opts = rowMergeOptions(fields);

  const byVersion = new Map((revisions ?? []).map((r) => [r.version, r]));
  const complete = !!revisions && Array.from({ length: resource.version - baseVersion }, (_, i) => baseVersion + i).every((v) => byVersion.has(v));
  if (!complete) {
    const baseRev = byVersion.get(baseVersion);
    for (const f of fields) {
      if (!baseRev) savedBy[f.path] = fallback;
      else {
        const before = rowsFromProps([f], baseRev.props, locale)[f.path];
        if (mergeField(f.path, before, before, rows[f.path], opts).status !== 'unchanged') savedBy[f.path] = fallback;
      }
    }
    return { resource, rows, savedBy };
  }
  for (let v = baseVersion; v < resource.version; v++) {
    const rev = byVersion.get(v)!;
    const next = byVersion.get(v + 1);
    const before = rowsFromProps(fields, rev.props, locale);
    const after = next ? rowsFromProps(fields, next.props, locale) : rows;
    for (const f of fields) {
      if (mergeField(f.path, before[f.path], before[f.path], after[f.path], opts).status !== 'unchanged') {
        savedBy[f.path] = { userId: rev.userId, at: rev.createdAt };
      }
    }
  }
  return { resource, rows, savedBy };
}

/** Merge the loaded version, the user's input and the latest version, field by field. */
export function mergeWithLatest(fields: FieldDef[], base: FormRows, mine: FormRows, latest: FormRows): FieldMerge<Row>[] {
  return mergeFields(
    fields.map((f) => f.path),
    base,
    mine,
    latest,
    rowMergeOptions(fields)
  );
}

/** Form rows after the merge (null when a conflict has no choice yet). */
export function mergedFormRows(fields: FieldDef[], merge: FieldMerge<Row>[], choices: Record<string, MergeChoice | undefined>): FormRows | null {
  const opts = rowMergeOptions(fields);
  const out: FormRows = {};
  for (const m of merge) {
    const rows = applyChoice(m, choices[m.path], opts);
    if (!rows) return null;
    out[m.path] = mergedRows(rows);
  }
  return out;
}
