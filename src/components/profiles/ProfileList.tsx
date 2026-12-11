'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from '@/lib/navigation';
import { useLocale, useTranslations } from 'use-intl';
import { formatTimestamp } from '@/lib/dates/timestamp';
import { profileDescriptionText } from '@/lib/profiles/standard/profiles';
import { Link } from '@/i18n/routing';
import { FaCheckCircle, FaCopy, FaEdit, FaExclamationTriangle, FaFileAlt, FaFileImport, FaMagic, FaPlus, FaSpinner, FaTrash } from 'react-icons/fa';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { classLabel, type Locale } from '@/lib/ui/glossary';
import { readError, shortIri, type InstallStandardResult, type ProfileDetail, type ProfileSummary } from './shared';

type ImportRow = { sourceUri: string; label: string; targetClass: string | null; propertyCount: number; id?: string; errors?: Array<{ message: string }> };

const button = 'inline-flex items-center gap-2 min-h-11 px-4 py-2 rounded-lg transition-colors disabled:bg-gray-400 disabled:text-white disabled:cursor-not-allowed';

export default function ProfileList({ projectId }: { projectId: string }) {
  const t = useTranslations('SettingsProfiles');
  const locale = useLocale() as Locale;
  const { advanced } = useAdvancedMode();
  const searchParams = useSearchParams();
  const base = `/api/projects/${projectId}`;
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(searchParams.get('saved') ? t('saved') : null);

  const [importOpen, setImportOpen] = useState(false);
  const [turtle, setTurtle] = useState('');
  const [importPreview, setImportPreview] = useState<ImportRow[] | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const fetchProfiles = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`${base}/profiles`, { cache: 'no-store' });
      if (!res.ok) throw new Error((await readError(res)).message);
      setProfiles((await res.json()).data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [base, t]);

  useEffect(() => {
    fetchProfiles();
  }, [fetchProfiles]);

  const conflicts = useMemo(() => {
    const byClass = new Map<string, ProfileSummary[]>();
    for (const p of profiles) for (const c of p.targetClasses) byClass.set(c, [...(byClass.get(c) ?? []), p]);
    return [...byClass.entries()].filter(([, ps]) => ps.length > 1);
  }, [profiles]);
  const missingTarget = profiles.filter((p) => p.targetClasses.length === 0);
  const name = (p: { label: string | null }) => p.label || t('untitled');

  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key);
    setNotice(null);
    setError(null);
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      await fetchProfiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('failed'));
    } finally {
      setBusy(null);
    }
  };

  const installStandard = () =>
    run('install', async () => {
      const res = await fetch(`${base}/profiles/install-standard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale }),
      });
      if (!res.ok) throw new Error((await readError(res)).message);
      const r: InstallStandardResult = await res.json();
      return r.created.length ? t('installDone', { count: r.created.length, names: r.created.map((c) => c.label).join('、') }) : t('installNothing');
    });

  const duplicate = (p: ProfileSummary) =>
    run(`dup-${p.id}`, async () => {
      const res = await fetch(`${base}/profiles/${p.id}/duplicate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!res.ok) throw new Error((await readError(res)).message);
      return t('duplicated', { name: name(p) });
    });

  const remove = (p: ProfileSummary) => {
    if (!window.confirm(t('removeConfirm', { name: name(p) }))) return;
    run(`del-${p.id}`, async () => {
      const res = await fetch(`${base}/profiles/${p.id}?version=${p.version}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await readError(res)).message);
      return t('removedProfile', { name: name(p) });
    });
  };

  const applySuggestion = (p: ProfileSummary) =>
    run(`fix-${p.id}`, async () => {
      const got = await fetch(`${base}/profiles/${p.id}`, { cache: 'no-store' });
      if (!got.ok) throw new Error((await readError(got)).message);
      const d: ProfileDetail = (await got.json()).profile;
      const res = await fetch(`${base}/profiles/${p.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: d.version, label: d.label, description: d.description, targetClass: p.suggestedTargetClass, properties: d.properties }),
      });
      if (!res.ok) throw new Error(`「${name(p)}」: ${(await readError(res)).message}`);
      return t('suggestionApplied', { name: name(p), kind: classLabel(p.suggestedTargetClass!, locale) });
    });

  const sendImport = async (dryRun: boolean) => {
    setImportError(null);
    setBusy(dryRun ? 'import-preview' : 'import');
    try {
      const res = await fetch(`${base}/profiles/import${dryRun ? '?dryRun=1' : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/turtle' },
        body: turtle,
      });
      if (!res.ok) throw new Error((await readError(res)).message);
      const body = await res.json();
      setImportPreview(body.data);
      if (!dryRun) {
        setNotice(t('imported', { count: body.created }));
        setImportOpen(false);
        setTurtle('');
        setImportPreview(null);
        await fetchProfiles();
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : t('failed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex flex-col md:flex-row md:justify-between md:items-start gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100 mb-2">{t('listTitle')}</h1>
          <p className="text-gray-700 dark:text-gray-300 max-w-2xl">{t('listIntro')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/projects/${projectId}/profiles/new`} className={`${button} bg-blue-600 text-white hover:bg-blue-700`}>
            <FaPlus aria-hidden /> {t('new')}
          </Link>
          {advanced && (
            <button type="button" onClick={() => setImportOpen((v) => !v)} className={`${button} border border-gray-400 text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-700`}>
              <FaFileImport aria-hidden /> {t('importTurtle')}
            </button>
          )}
        </div>
      </div>

      <section className="mb-6 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1">
          <h2 className="font-semibold text-blue-900 dark:text-blue-100">{t('standardTitle')}</h2>
          <p className="text-sm text-blue-900 dark:text-blue-200">{t('standardHint')}</p>
        </div>
        <button type="button" onClick={installStandard} disabled={busy !== null} className={`${button} bg-blue-700 text-white hover:bg-blue-800 shrink-0`}>
          {busy === 'install' ? <FaSpinner className="animate-spin" aria-hidden /> : <FaMagic aria-hidden />} {t('installStandard')}
        </button>
      </section>

      {advanced && importOpen && (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 mb-6 space-y-3">
          <h2 className="font-semibold text-gray-800 dark:text-gray-100">{t('importTurtle')}</h2>
          <p className="text-sm text-gray-700 dark:text-gray-300">{t('importTurtleHint')}</p>
          <input
            type="file"
            accept=".ttl,text/turtle"
            className="text-sm text-gray-700 dark:text-gray-300"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setTurtle(await f.text());
              setImportPreview(null);
            }}
          />
          <textarea
            className="w-full h-40 font-mono text-xs p-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100"
            placeholder="@prefix sh: <http://www.w3.org/ns/shacl#> . ..."
            value={turtle}
            onChange={(e) => {
              setTurtle(e.target.value);
              setImportPreview(null);
            }}
          />
          {importError && <p className="text-sm text-red-700 dark:text-red-400">{importError}</p>}
          {importPreview && (
            <ul className="text-sm divide-y divide-gray-200 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded">
              {importPreview.map((r) => (
                <li key={r.sourceUri} className="p-2 flex flex-wrap gap-2 items-center">
                  <span className="font-medium text-gray-800 dark:text-gray-100">{r.label}</span>
                  <span className="text-gray-600 dark:text-gray-400">{r.targetClass ? shortIri(r.targetClass) : '—'}</span>
                  <span className="text-gray-600 dark:text-gray-400">{t('fieldCount', { count: r.propertyCount })}</span>
                  {r.errors?.map((e) => (
                    <span key={e.message} className="text-red-700 dark:text-red-400">
                      {e.message}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <button type="button" disabled={!turtle.trim() || busy !== null} onClick={() => sendImport(true)} className={`${button} bg-gray-700 text-white hover:bg-gray-800`}>
              {busy === 'import-preview' && <FaSpinner className="animate-spin" />} {t('check')}
            </button>
            <button
              type="button"
              disabled={!importPreview || importPreview.every((r) => r.errors) || busy !== null}
              onClick={() => sendImport(false)}
              className={`${button} bg-green-700 text-white hover:bg-green-800`}
            >
              {busy === 'import' && <FaSpinner className="animate-spin" />} {t('import')}
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div role="status" className="mb-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-3 text-green-900 dark:text-green-200">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="mb-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {!loading && conflicts.length > 0 && (
        <div className="mb-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4 text-amber-900 dark:text-amber-200">
          <p className="font-medium flex items-center gap-2">
            <FaExclamationTriangle aria-hidden /> {t('conflictsTitle')}
          </p>
          <p className="mt-1 text-sm">{t('conflictsHint')}</p>
          <ul className="mt-2 list-disc list-inside text-sm">
            {conflicts.map(([cls, ps]) => (
              <li key={cls}>
                {t('conflictsItem', { kind: classLabel(cls, locale), name: name(ps.find((p) => p.activeFor.includes(cls)) ?? { label: null }), others: ps.length - 1 })}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!loading && missingTarget.length > 0 && (
        <div className="mb-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4 text-amber-900 dark:text-amber-200">
          <p className="font-medium flex items-center gap-2">
            <FaExclamationTriangle aria-hidden /> {t('missingTargetTitle', { count: missingTarget.length })}
          </p>
          <p className="mt-1 text-sm">{t('missingTargetHint')}</p>
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center py-12">
          <FaSpinner className="animate-spin text-3xl text-blue-600 dark:text-blue-400 mr-3" aria-hidden />
          <span className="text-gray-700 dark:text-gray-300">{t('loading')}</span>
        </div>
      )}

      {!loading && (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow">
          {profiles.length === 0 ? (
            <div className="text-center py-12 px-4">
              <FaFileAlt className="mx-auto text-5xl text-gray-400 dark:text-gray-500 mb-4" aria-hidden />
              <p className="text-gray-800 dark:text-gray-200 text-lg font-medium">{t('empty')}</p>
              <p className="text-gray-600 dark:text-gray-400 mt-2">{t('emptyHint')}</p>
            </div>
          ) : (
            <ul className="divide-y divide-gray-200 dark:divide-gray-700">
              {profiles.map((p) => {
                const isActive = p.activeFor.length > 0;
                return (
                  <li key={p.id} className="p-4 sm:p-6">
                    <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <Link href={`/projects/${projectId}/profiles/${p.id}/edit`} className="text-lg font-semibold text-gray-800 dark:text-gray-100 hover:underline">
                            {name(p)}
                          </Link>
                          {isActive && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-sm rounded bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300">
                              <FaCheckCircle aria-hidden /> {t('inUse')}
                            </span>
                          )}
                          {p.targetClasses.length > 0 && !isActive && (
                            <span className="px-2 py-0.5 text-sm rounded bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-300">{t('notInUse')}</span>
                          )}
                        </div>
                        <p className="text-gray-700 dark:text-gray-300">
                          {p.targetClasses.length
                            ? t('forKinds', { kinds: p.targetClasses.map((c) => classLabel(c, locale)).join('、') })
                            : t('noKind')}
                          {' ・ '}
                          {t('fieldCount', { count: p.propertyCount })}
                          {' ・ '}
                          {t('updated', { time: formatTimestamp(p.updatedAt, locale) })}
                        </p>
                        {p.description && <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">{profileDescriptionText(p.description, locale)}</p>}
                        {p.targetClasses.length === 0 && p.suggestedTargetClass && (
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => applySuggestion(p)}
                            className="mt-2 min-h-11 px-3 rounded border border-amber-500 text-amber-900 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/30 disabled:opacity-50"
                          >
                            {busy === `fix-${p.id}` ? t('applying') : t('useSuggested', { name: classLabel(p.suggestedTargetClass, locale) })}
                          </button>
                        )}
                        {p.sameTargetProfiles.length > 0 && (
                          <p className="text-sm text-amber-800 dark:text-amber-300 mt-1">
                            {t('sameTarget', { names: p.sameTargetProfiles.map((o) => `${name(o)}${o.active ? t('inUseSuffix') : ''}`).join('、') })}
                          </p>
                        )}
                        {advanced && (
                          <p className="text-xs text-gray-600 dark:text-gray-400 break-all mt-1">
                            <code>{p.uri}</code> ・ {p.targetClasses.map(shortIri).join(', ')} ・ {t('version', { version: p.version })}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <Link href={`/projects/${projectId}/profiles/${p.id}/edit`} className={`${button} bg-blue-50 dark:bg-blue-900/30 text-blue-800 dark:text-blue-200 hover:bg-blue-100`}>
                          <FaEdit aria-hidden /> {t('edit')}
                        </Link>
                        <button type="button" disabled={busy !== null} onClick={() => duplicate(p)} className={`${button} bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 hover:bg-gray-200`}>
                          {busy === `dup-${p.id}` ? <FaSpinner className="animate-spin" aria-hidden /> : <FaCopy aria-hidden />} {t('duplicate')}
                        </button>
                        <button type="button" disabled={busy !== null} onClick={() => remove(p)} className={`${button} text-red-800 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/30`}>
                          {busy === `del-${p.id}` ? <FaSpinner className="animate-spin" aria-hidden /> : <FaTrash aria-hidden />} {t('remove')}
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
