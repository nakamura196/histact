'use client';

import { useRef, useState } from 'react';
import { useParams } from '@/lib/navigation';
import { useTranslations } from 'use-intl';
import { FaCheckCircle, FaDownload, FaExclamationTriangle, FaFileExcel, FaSearch, FaSpinner, FaUpload } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { fetchExisting, importSubjects, readJson, saveFile } from '@/lib/import/browser';
import type { ParsedSubject } from '@/lib/rdf/serialize';
import ImportPreview, { type ImportResponse } from '../import/ImportPreview';

type Issue = { sheet: string; row: number; column: string; message: string };
type Converted = { subjects: ParsedSubject[]; turtle: string };

const MAX_XLSX_BYTES = 10 * 1024 * 1024;

/**
 * The workbook is read and written in the browser (exceljs and the conversion
 * load as a separate chunk when needed); the API only receives the resulting
 * records as JSON batches (src/lib/import/batches.ts).
 */
const loadExcel = () => Promise.all([import('exceljs'), import('@/lib/excel/workbook'), import('@/lib/excel/template'), import('@/lib/rdf/serialize')]);

const step = 'flex items-center justify-center w-8 h-8 rounded-full bg-blue-600 text-white font-bold shrink-0';

export default function ExcelImportPage() {
  const { id: projectId } = useParams<{ id: string }>();
  const t = useTranslations('SettingsExcel');
  const { advanced } = useAdvancedMode();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<'template' | 'check' | 'import' | null>(null);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<{ errors: Issue[]; warnings: Issue[] }>({ errors: [], warnings: [] });
  const [converted, setConverted] = useState<Converted | null>(null);
  const [preview, setPreview] = useState<ImportResponse | null>(null);
  const [done, setDone] = useState<ImportResponse | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const reset = () => {
    setError(null);
    setIssues({ errors: [], warnings: [] });
    setConverted(null);
    setPreview(null);
    setDone(null);
  };

  const downloadTemplate = async () => {
    setBusy('template');
    setTemplateError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/convert/participants`, { cache: 'no-store' });
      if (res.status === 401 && !(await res.clone().json().catch(() => ({}))).code) throw new Error(t('signIn'));
      const { participants } = await readJson<{ participants: Array<{ name: string; page: string; permission: string }> }>(res, t('templateFailed'));
      const [, , template] = await loadExcel();
      const buffer = await template.buildTemplate(participants);
      saveFile(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), template.templateFileName(projectId));
    } catch (err) {
      setTemplateError(err instanceof Error ? err.message : t('templateFailed'));
    } finally {
      setBusy(null);
    }
  };

  const pick = (f: File | undefined) => {
    if (!f) return;
    reset();
    if (!f.name.toLowerCase().endsWith('.xlsx')) {
      setError(t('notXlsx'));
      return;
    }
    setFile(f);
  };

  const postImport = async (subjects: ParsedSubject[], dryRun: boolean): Promise<ImportResponse> => {
    try {
      return await importSubjects(projectId, subjects, { dryRun, failed: t('importFailed'), onProgress: (n, total) => setProgress({ done: n, total }) });
    } finally {
      setProgress(null);
    }
  };

  const check = async () => {
    if (!file) return;
    reset();
    setBusy('check');
    try {
      if (file.size > MAX_XLSX_BYTES) throw new Error(t('tooLarge'));
      const [{ default: ExcelJS }, workbookLib, , rdf] = await loadExcel();
      const workbook = new ExcelJS.Workbook();
      try {
        await workbook.xlsx.load(await file.arrayBuffer());
      } catch {
        throw new Error(t('notReadable'));
      }
      const existing = await fetchExisting(projectId, t('readFailed'));
      const graphUri = `https://api.rdm.nii.ac.jp/v2/nodes/${projectId}/`;
      const result = workbookLib.convertWorkbook(workbook, { projectId, graphUri, existing });
      setIssues({ errors: result.errors, warnings: result.warnings });
      if (result.errors.length) {
        const first = result.errors[0];
        const where = first.row > 0 ? t('issueAt', { sheet: first.sheet, row: first.row, column: first.column }) : first.sheet;
        throw new Error(t('hasErrors', { count: result.errors.length, where, message: first.message }));
      }
      if (result.subjects.length === 0) throw new Error(t('noRows'));
      setConverted({ subjects: result.subjects, turtle: advanced ? rdf.serializeRdf('turtle', result.subjects, graphUri) : '' });
      setPreview(await postImport(result.subjects, true));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('readFailed'));
    } finally {
      setBusy(null);
    }
  };

  const confirm = async () => {
    if (!converted) return;
    setBusy('import');
    setError(null);
    try {
      setDone(await postImport(converted.subjects, false));
      setPreview(null);
      setConverted(null);
      setIssues({ errors: [], warnings: [] });
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setError(err instanceof Error ? err.message : t('importFailed'));
    } finally {
      setBusy(null);
    }
  };

  const nothingToDo = preview && preview.stats.created === 0 && preview.stats.updated === 0;

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-2xl mx-auto">
        <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100 mb-2 flex items-center gap-2">
          <FaFileExcel className="text-green-700" aria-hidden />
          {t('title')}
        </h1>
        <p className="text-gray-700 dark:text-gray-300 mb-6">{t('intro')}</p>

        {done && (
          <div role="status" className="mb-6 p-4 rounded-lg flex items-start gap-3 bg-green-50 dark:bg-green-900/30 text-green-900 dark:text-green-100">
            <FaCheckCircle className="mt-1 flex-shrink-0" aria-hidden />
            <p>
              {t('done', { created: done.stats.created, updated: done.stats.updated })}{' '}
              <Link href={`/projects/${projectId}`} className="underline font-medium">
                {t('toDashboard')}
              </Link>
            </p>
          </div>
        )}

        {/* Step 1 */}
        <section className="bg-white dark:bg-gray-800 rounded-lg shadow-md p-4 sm:p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-3 flex items-center gap-3">
            <span className={step}>1</span>
            {t('step1')}
          </h2>
          <p className="text-gray-700 dark:text-gray-300 mb-4">{t('step1Body')}</p>
          <button
            type="button"
            onClick={downloadTemplate}
            disabled={busy !== null}
            className="inline-flex items-center gap-2 min-h-11 px-4 py-2 bg-green-700 hover:bg-green-800 disabled:bg-gray-400 text-white font-medium rounded-lg"
          >
            {busy === 'template' ? <FaSpinner className="animate-spin" aria-hidden /> : <FaDownload aria-hidden />}
            {busy === 'template' ? t('templateMaking') : t('templateButton')}
          </button>
          {templateError && (
            <p role="alert" className="mt-3 p-3 rounded bg-red-50 dark:bg-red-900/30 text-red-800 dark:text-red-200">
              {templateError}
            </p>
          )}
        </section>

        {/* Step 2 */}
        <section className="bg-white dark:bg-gray-800 rounded-lg shadow-md p-4 sm:p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-3 flex items-center gap-3">
            <span className={step}>2</span>
            {t('step2')}
          </h2>
          <p className="text-gray-700 dark:text-gray-300 mb-4">{t('step2Body')}</p>
          <div
            onDrop={(e) => {
              e.preventDefault();
              pick(e.dataTransfer.files[0]);
            }}
            onDragOver={(e) => e.preventDefault()}
            className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-6 text-center"
          >
            <input ref={fileInputRef} id="excel-file" type="file" accept=".xlsx" onChange={(e) => pick(e.target.files?.[0])} className="sr-only" />
            <FaFileExcel className="mx-auto text-4xl text-gray-400 mb-3" aria-hidden />
            {file ? (
              <p className="text-gray-900 dark:text-gray-100 font-medium break-all">{file.name}</p>
            ) : (
              <p className="text-gray-700 dark:text-gray-300">{t('drop')}</p>
            )}
            <label htmlFor="excel-file" className="mt-3 inline-flex items-center min-h-11 px-4 py-2 rounded-lg border border-gray-400 text-gray-800 dark:text-gray-100 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700">
              {file ? t('chooseOther') : t('choose')}
            </label>
          </div>
          <button
            type="button"
            onClick={check}
            disabled={busy !== null || !file}
            className="mt-4 w-full min-h-12 py-3 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white font-medium rounded-lg flex items-center justify-center gap-2"
          >
            {busy === 'check' ? <FaSpinner className="animate-spin" aria-hidden /> : <FaSearch aria-hidden />}
            {busy === 'check' ? (progress ? t('progress', progress) : t('checking')) : t('check')}
          </button>

          {error && (
            <div role="alert" className="mt-4 p-4 rounded-lg flex items-start gap-3 bg-red-50 dark:bg-red-900/30 text-red-800 dark:text-red-200">
              <FaExclamationTriangle className="mt-1 flex-shrink-0" aria-hidden />
              <p>{error}</p>
            </div>
          )}
          {issues.errors.length > 0 && <IssueList title={t('errorsTitle', { count: issues.errors.length })} items={issues.errors} tone="error" />}
        </section>

        {/* Step 3 */}
        {preview && (
          <section className="bg-white dark:bg-gray-800 rounded-lg shadow-md p-4 sm:p-6 mb-6">
            <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-1 flex items-center gap-3">
              <span className={step}>3</span>
              {t('step3')}
            </h2>
            <p className="text-gray-700 dark:text-gray-300 mb-4">{t('step3Body')}</p>
            <ImportPreview data={preview} />
            {issues.warnings.length > 0 && <IssueList title={t('warningsTitle', { count: issues.warnings.length })} items={issues.warnings} tone="warning" />}
            {advanced && converted && (
              <details className="mt-4">
                <summary className="cursor-pointer text-sm text-gray-700 dark:text-gray-300">Turtle</summary>
                <pre className="mt-2 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg p-3 text-xs font-mono overflow-x-auto max-h-64">{converted.turtle}</pre>
              </details>
            )}
            {nothingToDo ? (
              <p className="mt-6 text-gray-700 dark:text-gray-300">{t('nothingToDo')}</p>
            ) : (
              <div className="flex flex-col sm:flex-row gap-3 mt-6">
                <button
                  type="button"
                  onClick={reset}
                  disabled={busy !== null}
                  className="flex-1 min-h-12 py-2 px-4 bg-gray-200 hover:bg-gray-300 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-800 dark:text-gray-100 font-medium rounded-lg"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  onClick={confirm}
                  disabled={busy !== null}
                  className="flex-1 min-h-12 flex items-center justify-center gap-2 py-2 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white font-medium rounded-lg"
                >
                  {busy === 'import' ? <FaSpinner className="animate-spin" aria-hidden /> : <FaUpload aria-hidden />}
                  {busy === 'import' && progress ? t('progress', progress) : t('confirm')}
                </button>
              </div>
            )}
          </section>
        )}

        <div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
          <h2 className="font-medium text-blue-900 dark:text-blue-100 mb-2">{t('notesTitle')}</h2>
          <ul className="text-blue-900 dark:text-blue-200 space-y-1 list-disc list-inside">
            <li>{t('noteNames')}</li>
            <li>{t('noteDates')}</li>
            <li>{t('noteTwice')}</li>
            <li>{t('noteExample')}</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

function IssueList({ title, items, tone }: { title: string; items: Issue[]; tone: 'error' | 'warning' }) {
  const t = useTranslations('SettingsExcel');
  const color = tone === 'error' ? 'bg-red-50 dark:bg-red-900/30 text-red-900 dark:text-red-100' : 'bg-amber-50 dark:bg-amber-900/30 text-amber-900 dark:text-amber-100';
  return (
    <div className={`mt-4 p-3 rounded-lg ${color}`}>
      <p className="font-semibold mb-1">{title}</p>
      <ul className="text-sm space-y-1 max-h-56 overflow-y-auto">
        {items.map((i, n) => (
          <li key={n}>
            {i.row > 0 ? t('issueAt', { sheet: i.sheet, row: i.row, column: i.column }) : i.sheet}: {i.message}
          </li>
        ))}
      </ul>
    </div>
  );
}
