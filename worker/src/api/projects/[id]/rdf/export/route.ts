import { authorizeProjectRead } from '@/lib/auth-helper';
import { buildCsv, type CsvInput } from '@/lib/rdf/csv';
import { EXPORT_FORMATS, SUBJECT_PAGE, countProjectRdf, isExportFormat, loadSubjectsPage } from '@/lib/rdf/formats';
import { countTriples, rdfWriter } from '@/lib/rdf/serialize';
import { projectGraphUri } from '@/lib/rdf/terms';
import { jsonError } from '@/lib/store/http';

export const dynamic = 'force-dynamic';

const FORMAT_IDS = [...Object.keys(EXPORT_FORMATS), 'csv'];

/**
 * GET /api/projects/{id}/rdf/export?format=turtle|ntriples|jsonld|csv[&lang=ja|en][&stats=1]
 *
 * Serializes the project's current content from Postgres (the source of truth).
 * - default: file download (Content-Disposition: attachment; <id>_<timestamp>.<ext>)
 *   RDF formats carry X-Subject-Count / X-Triple-Count headers
 * - format=csv: one row per research record (src/lib/rdf/csv.ts). X-Record-Count header.
 * - stats=1: JSON { projectId, graphUri, records, subjects, triples, formats }, counted in SQL
 *   (records = live activity + entity + agent rows)
 *
 * The whole project is read and written in one request. On Cloudflare Workers
 * that is bounded by the per-request CPU limit, so large projects should use
 * the paged GET /api/projects/{id}/rdf/subjects (the export page and
 * `hisrepo rdf export` do, and write the file on the client).
 *
 * Read access required (assertCanRead): anyone for a project that is public on
 * GakuNin RDM; otherwise a session or API key of someone who can see the project.
 * 401 unauthorized / 403 access_forbidden.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  if (!/^[a-z0-9]{3,20}$/i.test(projectId)) return jsonError(400, 'projectId が不正です');

  const sp = new URL(request.url).searchParams;
  const formatParam = sp.get('format') ?? 'turtle';
  if (formatParam !== 'csv' && !isExportFormat(formatParam)) {
    return jsonError(400, `format は ${FORMAT_IDS.join(' / ')} のいずれかです`);
  }
  const graphUri = projectGraphUri(projectId);
  const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, '');

  try {
    if (sp.get('stats') === '1') {
      const counts = await countProjectRdf(projectId);
      return Response.json({
        projectId,
        graphUri,
        ...counts,
        formats: [
          ...Object.entries(EXPORT_FORMATS).map(([id, f]) => ({ id, ...f })),
          { id: 'csv', mime: 'text/csv', ext: 'csv', label: 'CSV' },
        ],
      });
    }

    if (formatParam === 'csv') {
      const all: CsvInput[] = [];
      for (let after: string | null = null, first = true; first || after; first = false) {
        const page: Awaited<ReturnType<typeof loadSubjectsPage>> = await loadSubjectsPage(projectId, { after, limit: SUBJECT_PAGE.max });
        all.push(...page.subjects);
        after = page.next;
      }
      const { csv, records } = buildCsv(all, sp.get('lang') === 'en' ? 'en' : 'ja');
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${projectId}_${timestamp}.csv"`,
          'X-Record-Count': String(records),
          'Cache-Control': 'no-store',
        },
      });
    }

    // One page at a time: only the text so far and the current page are in memory.
    const writer = rdfWriter(formatParam, graphUri);
    const parts = [writer.head()];
    let subjects = 0;
    let triples = 0;
    for (let after: string | null = null, first = true; first || after; first = false) {
      const page: Awaited<ReturnType<typeof loadSubjectsPage>> = await loadSubjectsPage(projectId, { after, limit: SUBJECT_PAGE.max });
      parts.push(writer.chunk(page.subjects));
      subjects += page.subjects.length;
      triples += countTriples(page.subjects);
      after = page.next;
    }
    parts.push(writer.tail());

    const { mime, ext } = EXPORT_FORMATS[formatParam];
    return new Response(parts.join(''), {
      status: 200,
      headers: {
        'Content-Type': `${mime}; charset=utf-8`,
        'Content-Disposition': `attachment; filename="${projectId}_${timestamp}.${ext}"`,
        'X-Subject-Count': String(subjects),
        'X-Triple-Count': String(triples),
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('RDF export error:', error);
    return jsonError(500, '書き出しに失敗しました');
  }
}
