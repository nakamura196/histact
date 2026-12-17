/**
 * Derive safe, reproducible notebook launch links (Binder / Google Colab) from a
 * HistAct resource's URLs (`schema:codeRepository`, `schema:url`, `schema:sameAs`)
 * and version (`schema:version`).
 *
 * Pure and client-safe (no server/DB imports). HistAct itself does not execute
 * notebooks; it points readers to external execution services (see
 * docs/design/architecture.md §4「ノートブックからの記録」).
 */
import { NS } from '@/lib/rdf/terms';

export type NotebookProvider = 'binder' | 'colab';

export type NotebookLink = {
  provider: NotebookProvider;
  /** External launch URL (always https://). */
  url: string;
  /** The repository or notebook URL stored on the resource. */
  sourceUrl: string;
  /** Owner/repo identifier when derived from GitHub/GitLab. */
  repo?: string;
  /** Git ref (branch, tag, or commit) used in the launch URL. */
  ref?: string;
  /** Notebook file path inside the repo, when known. */
  notebookPath?: string;
};

export type NotebookLinkInput = {
  urls: string[];
  types?: string[];
  version?: string | null;
  label?: string | null;
};

const CODE_TYPES = new Set([
  `${NS.schema}SoftwareSourceCode`,
  'https://schema.org/SoftwareSourceCode',
]);

const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;
const SAFE_REF = /^[A-Za-z0-9._/-]+$/;
const COMMIT_RE = /\b([0-9a-f]{7,40})\b/i;
const IPYNB_IN_TEXT_RE = /(?:^|[\s([「『])([A-Za-z0-9_./-]+\.ipynb)(?=$|[\s)\]」』,;:])/;

function parseSafeHttpUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u;
  } catch {
    return null;
  }
}

function isSafePath(path: string): boolean {
  if (!path || path.startsWith('/') || path.includes('\\')) return false;
  const parts = path.split('/');
  return parts.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..' && !/[\s?#]/.test(seg));
}

/** Extract a usable git ref (commit SHA or tag) from `schema:version` text. */
export function extractGitRef(version: string | null | undefined): string | null {
  if (!version) return null;
  const trimmed = version.trim();
  if (!trimmed) return null;
  // Prefer an explicit commit hash (e.g. "commit 559512d83cc0d2..." or "v0.3 (commit 4f2a9c1)")
  const commit = COMMIT_RE.exec(trimmed);
  if (commit) return commit[1];
  // Otherwise accept a clean single-token tag/branch (e.g. "v1.2.0", "main")
  if (!/\s/.test(trimmed) && SAFE_REF.test(trimmed) && !trimmed.includes('..') && !trimmed.startsWith('/')) {
    return trimmed;
  }
  return null;
}

/** Extract an explicit `.ipynb` path mentioned in a resource label (e.g. "article.ipynb (article notebook)"). */
export function extractNotebookPathHint(label: string | null | undefined): string | null {
  if (!label) return null;
  const m = IPYNB_IN_TEXT_RE.exec(label);
  if (!m) return null;
  const candidate = m[1].replace(/^\.\//, '');
  return isSafePath(candidate) ? candidate : null;
}

function isCodeResource(types: string[] | undefined): boolean {
  return Boolean(types?.some((t) => CODE_TYPES.has(t)));
}

/**
 * Derive Binder and/or Google Colab launch links from a resource's URLs.
 *
 * Rules:
 * - Direct `mybinder.org` and `colab.research.google.com` URLs are always recognized.
 * - GitHub/GitLab `.ipynb` blob URLs are always recognized.
 * - GitHub/GitLab repository/tree URLs and Zenodo DOIs only produce launch links when
 *   the resource is a `schema:SoftwareSourceCode` (so citations or software homepages
 *   do not get spurious Binder buttons).
 */
export function deriveNotebookLinks(input: NotebookLinkInput): NotebookLink[] {
  const isCode = isCodeResource(input.types);
  const versionRef = extractGitRef(input.version);
  const labelNbPath = isCode ? extractNotebookPathHint(input.label) : null;

  const results: NotebookLink[] = [];
  const seen = new Set<string>();
  const push = (link: NotebookLink) => {
    const key = `${link.provider}|${link.url}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push(link);
    }
  };

  for (const rawUrl of input.urls) {
    const u = parseSafeHttpUrl(rawUrl);
    if (!u) continue;
    const host = u.hostname.toLowerCase();

    // 1. Direct Binder URL
    if (host === 'mybinder.org' && u.pathname.startsWith('/v2/')) {
      push({ provider: 'binder', url: `https://${u.host}${u.pathname}${u.search}`, sourceUrl: rawUrl });
      continue;
    }

    // 2. Direct Google Colab URL
    if (host === 'colab.research.google.com') {
      push({ provider: 'colab', url: `https://${u.host}${u.pathname}${u.search}`, sourceUrl: rawUrl });
      continue;
    }

    // 3. GitHub
    if (host === 'github.com' || host === 'www.github.com') {
      const segs = u.pathname.split('/').filter(Boolean);
      if (segs.length < 2) continue;
      const owner = segs[0];
      const repo = segs[1].replace(/\.git$/i, '');
      if (!SAFE_SEGMENT.test(owner) || !SAFE_SEGMENT.test(repo)) continue;

      const mode = segs[2]; // 'blob' | 'tree' | undefined
      if (mode === 'blob' && segs.length >= 5) {
        const ref = segs[3];
        const filePath = segs.slice(4).join('/');
        if (!SAFE_REF.test(ref) || ref.includes('..') || !isSafePath(filePath)) continue;
        const isNotebook = filePath.toLowerCase().endsWith('.ipynb');
        if (!isNotebook && !isCode) continue;

        const binderUrl = isNotebook
          ? `https://mybinder.org/v2/gh/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}?labpath=${encodeURIComponent(filePath)}`
          : `https://mybinder.org/v2/gh/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}?urlpath=${encodeURIComponent(`lab/tree/${filePath}`)}`;
        push({
          provider: 'binder',
          url: binderUrl,
          sourceUrl: rawUrl,
          repo: `${owner}/${repo}`,
          ref,
          notebookPath: isNotebook ? filePath : undefined,
        });
        if (isNotebook) {
          push({
            provider: 'colab',
            url: `https://colab.research.google.com/github/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/blob/${encodeURIComponent(ref)}/${filePath.split('/').map(encodeURIComponent).join('/')}`,
            sourceUrl: rawUrl,
            repo: `${owner}/${repo}`,
            ref,
            notebookPath: filePath,
          });
        }
        continue;
      }

      if (mode === 'tree' && segs.length >= 4) {
        if (!isCode) continue;
        const ref = segs[3];
        const dirPath = segs.slice(4).join('/');
        if (!SAFE_REF.test(ref) || ref.includes('..')) continue;
        if (dirPath && !isSafePath(dirPath)) continue;
        const query = dirPath ? `?urlpath=${encodeURIComponent(`lab/tree/${dirPath}`)}` : '';
        push({
          provider: 'binder',
          url: `https://mybinder.org/v2/gh/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}${query}`,
          sourceUrl: rawUrl,
          repo: `${owner}/${repo}`,
          ref,
        });
        continue;
      }

      if (segs.length === 2 && isCode) {
        const ref = versionRef ?? 'HEAD';
        const query = labelNbPath ? `?labpath=${encodeURIComponent(labelNbPath)}` : '';
        push({
          provider: 'binder',
          url: `https://mybinder.org/v2/gh/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}${query}`,
          sourceUrl: rawUrl,
          repo: `${owner}/${repo}`,
          ref,
          notebookPath: labelNbPath ?? undefined,
        });
        continue;
      }
    }

    // 4. GitLab
    if (host === 'gitlab.com' || host === 'www.gitlab.com') {
      const segs = u.pathname.split('/').filter(Boolean);
      if (segs.length < 2) continue;
      const owner = segs[0];
      const repo = segs[1].replace(/\.git$/i, '');
      if (!SAFE_SEGMENT.test(owner) || !SAFE_SEGMENT.test(repo)) continue;
      const encodedProject = encodeURIComponent(`${owner}/${repo}`);

      // GitLab blob: /<owner>/<repo>/-/blob/<ref>/<path>
      if (segs[2] === '-' && segs[3] === 'blob' && segs.length >= 6) {
        const ref = segs[4];
        const filePath = segs.slice(5).join('/');
        if (!SAFE_REF.test(ref) || ref.includes('..') || !isSafePath(filePath)) continue;
        const isNotebook = filePath.toLowerCase().endsWith('.ipynb');
        if (!isNotebook && !isCode) continue;
        const query = isNotebook ? `?labpath=${encodeURIComponent(filePath)}` : '';
        push({
          provider: 'binder',
          url: `https://mybinder.org/v2/gl/${encodedProject}/${encodeURIComponent(ref)}${query}`,
          sourceUrl: rawUrl,
          repo: `${owner}/${repo}`,
          ref,
          notebookPath: isNotebook ? filePath : undefined,
        });
        continue;
      }

      if (segs.length === 2 && isCode) {
        const ref = versionRef ?? 'HEAD';
        const query = labelNbPath ? `?labpath=${encodeURIComponent(labelNbPath)}` : '';
        push({
          provider: 'binder',
          url: `https://mybinder.org/v2/gl/${encodedProject}/${encodeURIComponent(ref)}${query}`,
          sourceUrl: rawUrl,
          repo: `${owner}/${repo}`,
          ref,
          notebookPath: labelNbPath ?? undefined,
        });
        continue;
      }
    }

    // 5. Zenodo (only for SoftwareSourceCode)
    if (isCode) {
      const zenodoDoi = host === 'doi.org' ? /^\/10\.5281\/zenodo\.(\d+)\/?$/.exec(u.pathname) : null;
      const zenodoRec = host === 'zenodo.org' ? /^\/records?\/(\d+)\/?$/.exec(u.pathname) : null;
      const zid = zenodoDoi?.[1] ?? zenodoRec?.[1];
      if (zid) {
        push({
          provider: 'binder',
          url: `https://mybinder.org/v2/zenodo/10.5281/zenodo.${zid}/`,
          sourceUrl: rawUrl,
        });
      }
    }
  }

  return results;
}
