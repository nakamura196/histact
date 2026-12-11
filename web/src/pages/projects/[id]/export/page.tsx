'use client';

import { useEffect, useState } from 'react';
import { useParams } from '@/lib/navigation';
import { useLocale, useTranslations } from 'use-intl';
import { FaDownload, FaExclamationTriangle, FaFileExcel, FaFileExport, FaServer, FaSpinner } from 'react-icons/fa';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { fetchAllSubjects, saveFile } from '@/lib/import/browser';
import type { Locale } from '@/lib/ui/glossary';

type Format = 'csv' | 'turtle' | 'ntriples' | 'jsonld';
type Stats = { records: number; subjects: number; triples: number; graphUri: string };

const EXT: Record<Format, string> = { csv: '.csv', turtle: '.ttl', ntriples: '.nt', jsonld: '.jsonld' };
const MIME: Record<Format, string> = { csv: 'text/csv', turtle: 'text/turtle', ntriples: 'application/n-triples', jsonld: 'application/ld+json' };

export default function ExportPage() {
  const { id: projectId } = useParams<{ id: string }>();
  const t = useTranslations('SettingsExport');
  const locale = useLocale();
  const { advanced } = useAdvancedMode();

  const [format, setFormat] = useState<Format>('csv');
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [read, setRead] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/projects/${projectId}/rdf/export?stats=1`, { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || t('countFailed'));
        if (!cancelled) setStats(data);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('failed')));
    return () => {
      cancelled = true;
    };
  }, [projectId, t]);

  const download = async () => {
    setLoading(true);
    setError(null);
    setDone(null);
    try {
      // Read the project page by page (GET …/rdf/subjects) and write the file here,
      // so a large project never has to be serialized in one API request.
      const all = await fetchAllSubjects(projectId, t('failed'), setRead);
      const graphUri = stats?.graphUri ?? `https://api.rdm.nii.ac.jp/v2/nodes/${projectId}/`;
      let body: string;
      if (format === 'csv') {
        const { buildCsv } = await import('@/lib/rdf/csv');
        body = buildCsv(all, locale as Locale).csv;
      } else {
        const { serializeRdf } = await import('@/lib/rdf/serialize');
        body = serializeRdf(format, all, graphUri);
      }
      const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, '');
      const fileName = `${projectId}_${timestamp}${EXT[format]}`;
      saveFile(new Blob([body], { type: `${MIME[format]};charset=utf-8` }), fileName);
      setDone(t('downloaded', { file: fileName }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('failed'));
    } finally {
      setLoading(false);
      setRead(null);
    }
  };

  const choice = (id: Format, icon: React.ReactNode, title: string, body: string) => (
    <label
      className={`flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-colors ${
        format === id ? 'border-blue-600 bg-blue-50 dark:bg-blue-900/20' : 'border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900/50'
      }`}
    >
      <input type="radio" name="format" value={id} checked={format === id} onChange={() => setFormat(id)} className="mt-1.5 w-5 h-5" />
      <span className="flex-1">
        <span className="flex items-center gap-2 font-semibold text-gray-900 dark:text-gray-100">
          {icon} {title}
        </span>
        <span className="block mt-1 text-gray-700 dark:text-gray-300">{body}</span>
      </span>
    </label>
  );

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-2xl mx-auto">
        <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100 mb-2 flex items-center gap-2">
          <FaFileExport className="text-blue-700 dark:text-blue-300" aria-hidden />
          {t('title')}
        </h1>
        <p className="text-gray-700 dark:text-gray-300 mb-6">{t('intro')}</p>

        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-md p-4 sm:p-6">
          <p className="text-lg text-gray-900 dark:text-gray-100">
            {stats ? t('recordCount', { count: stats.records }) : <span className="text-gray-500">{t('counting')}</span>}
          </p>
          {advanced && stats && (
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-400 break-all">
              {t('advancedCounts', { subjects: stats.subjects, triples: stats.triples })} ・ <code>{stats.graphUri}</code>
            </p>
          )}

          <fieldset className="mt-6 space-y-3">
            <legend className="font-semibold text-gray-800 dark:text-gray-200 mb-2">{t('question')}</legend>
            {choice('csv', <FaFileExcel className="text-green-700" aria-hidden />, t('csvTitle'), t('csvBody'))}
            {choice('turtle', <FaServer className="text-blue-700" aria-hidden />, t('turtleTitle'), t('turtleBody'))}
            {advanced && choice('ntriples', null, 'N-Triples (.nt)', t('ntriplesBody'))}
            {advanced && choice('jsonld', null, 'JSON-LD (.jsonld)', t('jsonldBody'))}
          </fieldset>

          {error && (
            <div role="alert" className="mt-4 p-4 rounded-lg flex items-start gap-3 bg-red-50 dark:bg-red-900/30 text-red-800 dark:text-red-200">
              <FaExclamationTriangle className="mt-0.5 flex-shrink-0" aria-hidden />
              <p>{error}</p>
            </div>
          )}
          {done && (
            <p role="status" className="mt-4 p-3 rounded-lg bg-green-50 dark:bg-green-900/20 text-green-900 dark:text-green-100">
              {done}
            </p>
          )}

          <button
            type="button"
            onClick={download}
            disabled={loading}
            className="mt-6 w-full min-h-12 py-3 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            {loading ? <FaSpinner className="animate-spin" aria-hidden /> : <FaDownload aria-hidden />}
            {loading ? (read !== null ? t('progress', { count: read }) : t('downloading')) : t(`button.${format}`)}
          </button>
        </div>

        <div className="mt-6 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
          <h2 className="font-medium text-blue-900 dark:text-blue-100 mb-2">{t('notesTitle')}</h2>
          <ul className="text-blue-900 dark:text-blue-200 space-y-1 list-disc list-inside">
            <li>{t('noteLatest')}</li>
            <li>{t('noteCsv')}</li>
            <li>{t('noteTurtle')}</li>
            {advanced && (
              <li>
                API: <code className="break-all">GET /api/projects/{projectId}/rdf/export?format={format}</code>
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
