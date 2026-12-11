/**
 * Three-way merge of edit-form values, field by field (U-19).
 *
 * When a save is refused because someone else saved first (409), the editor
 * holds three versions of every field:
 *   base   — what the user loaded when the editor opened
 *   mine   — what the user has entered since
 *   theirs — what is saved now
 *
 * Each field is decided as a whole (a field = one predicate with all its values):
 *   - only I changed it          → 'mine'    (keep my input)
 *   - only they changed it       → 'theirs'  (take the saved value)
 *   - neither changed it         → 'unchanged' (saved value)
 *   - both changed it the same   → 'same'    (saved value; nothing to ask)
 *   - both changed it differently → 'conflict' (the user chooses: mine / theirs / both)
 *
 * A cleared field counts as a change (clearing vs editing is a conflict).
 * Pure and generic: values are compared through `key`, so the caller decides
 * what "the same value" means (dates as normalized value + written text, text
 * with its language tag, IRIs as-is).
 */

export type MergeStatus = 'unchanged' | 'mine' | 'theirs' | 'same' | 'conflict';
export type MergeChoice = 'mine' | 'theirs' | 'both';

export type FieldMerge<T> = {
  path: string;
  status: MergeStatus;
  base: T[];
  mine: T[];
  theirs: T[];
  /** Values to use without asking; for a conflict, null until the user chooses. */
  resolved: T[] | null;
};

export type MergeOptions<T> = {
  /** Identity of one value; values with the same key are the same value. */
  key: (value: T, path: string) => string;
  /** Values that do not count (empty input rows). Default: none. */
  isEmpty?: (value: T, path: string) => boolean;
};

function listKey<T>(list: T[], path: string, opts: MergeOptions<T>): string {
  return JSON.stringify(list.filter((v) => !opts.isEmpty?.(v, path)).map((v) => opts.key(v, path)));
}

/** Merge one field. */
export function mergeField<T>(path: string, base: T[], mine: T[], theirs: T[], opts: MergeOptions<T>): FieldMerge<T> {
  const b = listKey(base, path, opts);
  const m = listKey(mine, path, opts);
  const t = listKey(theirs, path, opts);
  const mineChanged = m !== b;
  const theirsChanged = t !== b;
  const status: MergeStatus = !mineChanged && !theirsChanged ? 'unchanged' : !theirsChanged ? 'mine' : !mineChanged ? 'theirs' : m === t ? 'same' : 'conflict';
  const resolved = status === 'mine' ? mine : status === 'conflict' ? null : theirs;
  return { path, status, base, mine, theirs, resolved };
}

/** Merge every field in `paths`. A path missing from a side has no values there. */
export function mergeFields<T>(
  paths: string[],
  base: Record<string, T[]>,
  mine: Record<string, T[]>,
  theirs: Record<string, T[]>,
  opts: MergeOptions<T>
): FieldMerge<T>[] {
  return paths.map((p) => mergeField(p, base[p] ?? [], mine[p] ?? [], theirs[p] ?? [], opts));
}

/** The saved values followed by my values that are not among them (「両方を残す」). */
export function unionValues<T>(path: string, theirs: T[], mine: T[], opts: MergeOptions<T>): T[] {
  const keep = (v: T) => !opts.isEmpty?.(v, path);
  const out = theirs.filter(keep);
  const seen = new Set(out.map((v) => opts.key(v, path)));
  for (const v of mine.filter(keep)) {
    const k = opts.key(v, path);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(v);
    }
  }
  return out;
}

/** Values of a field after the user's choice (non-conflicts ignore `choice`). */
export function applyChoice<T>(field: FieldMerge<T>, choice: MergeChoice | undefined, opts: MergeOptions<T>): T[] | null {
  if (field.resolved) return field.resolved;
  if (choice === 'mine') return field.mine;
  if (choice === 'theirs') return field.theirs;
  if (choice === 'both') return unionValues(field.path, field.theirs, field.mine, opts);
  return null;
}

/** Fields that still need a choice. */
export const unresolvedPaths = <T>(fields: FieldMerge<T>[], choices: Record<string, MergeChoice | undefined>) =>
  fields.filter((f) => f.status === 'conflict' && !choices[f.path]).map((f) => f.path);
