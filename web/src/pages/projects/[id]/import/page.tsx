'use client';

import { useState, useRef } from 'react';
import { useParams } from '@/lib/navigation';
import { useTranslations } from 'use-intl';
import { FaUpload, FaSpinner, FaCheckCircle, FaExclamationTriangle, FaFileImport, FaSearch, FaFileExcel } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { importSubjects } from '@/lib/import/browser';
import type { ParsedSubject } from '@/lib/rdf/serialize';
import ImportPreview, { type ImportResponse } from './ImportPreview';

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED = ['.ttl', '.turtle', '.nt'];

export default function RdfImportPage() {
  const params = useParams();
  const projectId = params.id as string;
  const t = useTranslations('SettingsImport');
  const { advanced } = useAdvancedMode();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [rdfText, setRdfText] = useState('');
  const [inputMode, setInputMode] = useState<'file' | 'text'>('file');
  const [loading, setLoading] = useState<'preview' | 'import' | null>(null);
  const [preview, setPreview] = useState<ImportResponse | null>(null);
  const [done, setDone] = useState<ImportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // Parsed once at the check step and sent again on confirm.
  const [parsed, setParsed] = useState<ParsedSubject[] | null>(null);

  const graphUri = `https://api.rdm.nii.ac.jp/v2/nodes/${projectId}/`;

  const reset = () => {
    setParsed(null);
    setPreview(null);
    setDone(null);
    setError(null);
  };

  const pickFile = (f: File | undefined) => {
    if (!f) return;
    reset();
    if (!ACCEPTED.some((ext) => f.name.toLowerCase().endsWith(ext))) {
      setError(t('wrongType'));
      return;
    }
    if (f.size > MAX_BYTES) {
      setError(t('tooLarge'));
      return;
    }
    setFile(f);
  };

  /**
   * Turtle / N-Triples are parsed here in the browser (n3 loads as a separate
   * chunk); the API receives the result as JSON batches (src/lib/import/batches.ts).
   */
  const parse = async (): Promise<ParsedSubject[]> => {
    const text = inputMode === 'file' && file ? await file.text() : rdfText;
    if (new Blob([text]).size > MAX_BYTES) throw new Error(t('tooLarge'));
    if (!text.trim()) throw new Error(t('enterText'));
    const { parseRdfText } = await import('@/lib/rdf/parse');
    const subjects = parseRdfText(text, graphUri);
    if (subjects.length === 0) throw new Error(t('noTriples'));
    return subjects;
  };

  const send = async (subjects: ParsedSubject[], dryRun: boolean) => {
    try {
      return await importSubjects(projectId, subjects, { dryRun, failed: t('failed'), onProgress: (n, total) => setProgress({ done: n, total }) });
    } finally {
      setProgress(null);
    }
  };

  const handlePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inputMode === 'file' && !file) return setError(t('chooseFile'));
    if (inputMode === 'text' && !rdfText.trim()) return setError(t('enterText'));
    reset();
    setLoading('preview');
    try {
      const subjects = await parse();
      setParsed(subjects);
      setPreview(await send(subjects, true));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('failed'));
    } finally {
      setLoading(null);
    }
  };

  const handleImport = async () => {
    if (!parsed) return;
    setLoading('import');
    setError(null);
    try {
      const result = await send(parsed, false);
      setDone(result);
      setPreview(null);
      setParsed(null);
      setFile(null);
      setRdfText('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setError(err instanceof Error ? err.message : t('failed'));
    } finally {
      setLoading(null);
    }
  };

  const tabClass = (active: boolean) =>
    `px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
      active
        ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
        : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
    }`;

  const nothingToDo = preview && preview.stats.created === 0 && preview.stats.updated === 0 && preview.stats.reclassified === 0;

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-3xl mx-auto">
        <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100 mb-2 flex items-center gap-2">
          <FaFileImport className="text-blue-700 dark:text-blue-300" aria-hidden />
          {t('title')}
        </h1>
        <p className="text-gray-700 dark:text-gray-300">{t('intro')}</p>
        <p className="mt-2 mb-6 text-gray-700 dark:text-gray-300">
          <FaFileExcel className="inline text-green-700 mr-1" aria-hidden />
          {t('excelHint')}{' '}
          <Link href={`/projects/${projectId}/convert`} className="text-blue-700 dark:text-blue-300 underline">
            {t('excelLink')}
          </Link>
        </p>

        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-md p-4 sm:p-6">
          {advanced && (
            <div className="flex border-b border-gray-200 dark:border-gray-700 mb-6">
              <button type="button" onClick={() => { setInputMode('file'); reset(); }} className={tabClass(inputMode === 'file')}>
                {t('tabFile')}
              </button>
              <button type="button" onClick={() => { setInputMode('text'); reset(); }} className={tabClass(inputMode === 'text')}>
                {t('tabText')}
              </button>
            </div>
          )}

          <form onSubmit={handlePreview}>
            {inputMode === 'file' || !advanced ? (
              <div
                onDrop={(e) => { e.preventDefault(); pickFile(e.dataTransfer.files[0]); }}
                onDragOver={(e) => e.preventDefault()}
                className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-8 text-center hover:border-blue-500 dark:hover:border-blue-400 transition-colors cursor-pointer"
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED.join(',')}
                  onChange={(e) => pickFile(e.target.files?.[0])}
                  className="hidden"
                />
                <FaUpload className="mx-auto text-4xl text-gray-400 dark:text-gray-500 mb-4" />
                {file ? (
                  <div>
                    <p className="text-gray-800 dark:text-gray-200 font-medium">{file.name}</p>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{(file.size / 1024).toFixed(2)} KB</p>
                  </div>
                ) : (
                  <div>
                    <p className="text-gray-700 dark:text-gray-300">{t('drop')}</p>
                    <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">{t('orClick')}</p>
                    <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">{t('accepted')}</p>
                  </div>
                )}
              </div>
            ) : (
              <div>
                <textarea
                  value={rdfText}
                  onChange={(e) => { setRdfText(e.target.value); reset(); }}
                  placeholder={`@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix prov: <http://www.w3.org/ns/prov#> .

<https://example.org/activity/1>
    a prov:Activity ;
    rdfs:label "Example" .`}
                  className="w-full h-64 p-4 border border-gray-300 dark:border-gray-600 rounded-lg bg-gray-50 dark:bg-gray-900 text-gray-800 dark:text-gray-200 font-mono text-sm resize-y focus:outline-none focus:ring-2 focus:ring-blue-500 dark:focus:ring-blue-400"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">Turtle / N-Triples</p>
              </div>
            )}

            {advanced && (
              <p className="mt-4 p-3 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm text-gray-700 dark:text-gray-300 break-all">
                Named graph: <code>{graphUri}</code>
              </p>
            )}

            {!preview && (
              <button
                type="submit"
                disabled={loading !== null || (inputMode === 'file' && !file) || (inputMode === 'text' && !rdfText.trim())}
                className="mt-6 w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 dark:disabled:bg-gray-600 text-white font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
              >
                {loading === 'preview' ? (
                  <><FaSpinner className="animate-spin" />{progress ? t('progress', progress) : t('checking')}</>
                ) : (
                  <><FaSearch />{t('check')}</>
                )}
              </button>
            )}
          </form>

          {error && (
            <div className="mt-4 p-4 rounded-lg flex items-start gap-3 bg-red-50 dark:bg-red-900/30 text-red-800 dark:text-red-200">
              <FaExclamationTriangle className="text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0" />
              <pre className="text-sm whitespace-pre-wrap">{error}</pre>
            </div>
          )}

          {preview && (
            <div className="mt-6 border-t border-gray-200 dark:border-gray-700 pt-6">
              <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-3">{t('previewTitle')}</h2>
              <ImportPreview data={preview} />
              {nothingToDo ? (
                <p className="mt-6 text-gray-700 dark:text-gray-300">{t('nothingToDo')}</p>
              ) : (
                <div className="flex gap-3 mt-6">
                  <button
                    type="button"
                    onClick={reset}
                    disabled={loading !== null}
                    className="flex-1 py-3 px-4 bg-gray-200 hover:bg-gray-300 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-800 dark:text-gray-100 font-medium rounded-lg transition-colors"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={handleImport}
                    disabled={loading !== null}
                    className="flex-1 py-3 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
                  >
                    {loading === 'import' ? <><FaSpinner className="animate-spin" />{progress ? t('progress', progress) : t('importing')}</> : <><FaUpload />{t('confirm')}</>}
                  </button>
                </div>
              )}
            </div>
          )}

          {done && (
            <div className="mt-6 p-4 rounded-lg flex items-start gap-3 bg-green-50 dark:bg-green-900/30 text-green-800 dark:text-green-200">
              <FaCheckCircle className="text-green-600 dark:text-green-400 mt-0.5 flex-shrink-0" />
              <p className="text-sm">
                {t('done', { created: done.stats.created, updated: done.stats.updated, unchanged: done.stats.unchanged })}{' '}
                <Link href={`/projects/${projectId}`} className="underline">{t('toDashboard')}</Link>
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
          <h2 className="font-medium text-blue-900 dark:text-blue-100 mb-2">{t('notesTitle')}</h2>
          <ul className="text-blue-900 dark:text-blue-200 space-y-1 list-disc list-inside">
            <li>{t('noteAdd')}</li>
            <li>{t('noteTwice')}</li>
            {advanced && <li>{t('noteRelative')}</li>}
            {advanced && (
              <li>
                CLI: <code className="break-all">hisrepo rdf import {projectId} data.ttl --dry-run</code>
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
