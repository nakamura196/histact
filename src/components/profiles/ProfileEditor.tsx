'use client';

import { ReadOnlyNotice, useCanWrite } from '@/components/layout/ProjectAccess';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { Link, useRouter } from '@/i18n/routing';
import { FaArrowDown, FaArrowUp, FaCheck, FaExclamationTriangle, FaPlus, FaSave, FaSpinner, FaTrash, FaUndo } from 'react-icons/fa';
import {
  DESCRIPTION_EXAMPLES,
  FIELD_TEMPLATES,
  VALUE_KINDS,
  kindName,
  kindOfShape,
  kindShape,
  matchTemplate,
  type FieldTemplate,
  type ShapeKind,
  type ValueKind,
} from '@/lib/profiles/standard/fields';
import { KNOWN_DATATYPES, expandCurie } from '@/lib/store/profile-input';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { classLabel as glossaryClassLabel, kindLabel, type Locale } from '@/lib/ui/glossary';
import { ReloginPrompt, authProblemOf, type AuthProblem } from '@/components/layout/ReloginPrompt';
import { isLeavingForSignIn, takeDraft, useDraftOnRelogin } from '@/components/resources/forms/draft';
import FormPreview, { type PreviewField } from './FormPreview';
import {
  CLASS_KINDS,
  IRI_NODE_KIND,
  readError,
  shortIri,
  type ClassKindId,
  type ClassNode,
  type EditablePropertyShape,
  type PredicateInfo,
  type ProfileDetail,
} from './shared';

type Row = {
  key: string;
  uri: string | null;
  path: string;
  name: string;
  description: string;
  kind: ShapeKind;
  /** The researcher picked 「入れるもの」 by hand: do not follow the name any more. */
  kindTouched: boolean;
  datatype: string | null;
  nodeKind: string | null;
  class: string;
  singleLine: boolean | null;
  options: string;
  minCount: number | null;
  maxCount: number | null;
};

const inputClass =
  'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500';
const labelClass = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';
const iconButton =
  'min-w-11 min-h-11 inline-flex items-center justify-center rounded text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30 disabled:cursor-not-allowed';

let rowSeq = 0;
const newKey = () => `row-${++rowSeq}`;
const LINK = '__link';

function toRow(p: EditablePropertyShape): Row {
  return {
    key: newKey(),
    uri: p.uri,
    path: p.path,
    name: p.name,
    description: p.description ?? '',
    kind: kindOfShape(p),
    kindTouched: true,
    datatype: p.datatype,
    nodeKind: p.nodeKind ?? (p.class ? IRI_NODE_KIND : null),
    class: p.class ?? '',
    singleLine: p.singleLine ?? null,
    options: (p.in ?? []).join('\n'),
    minCount: p.minCount,
    maxCount: p.maxCount,
  };
}

function withKind(row: Row, kind: ShapeKind): Row {
  if (kind === 'other') return { ...row, kind };
  const s = kindShape(kind);
  return { ...row, kind, datatype: s.datatype, nodeKind: s.nodeKind, class: s.class ?? '', singleLine: s.singleLine };
}

const optionList = (text: string) => [...new Set(text.split('\n').map((v) => v.trim()).filter(Boolean))];

export default function ProfileEditor({ projectId, profileId }: { projectId: string; profileId?: string }) {
  const canWrite = useCanWrite();
  const t = useTranslations('SettingsProfiles');
  const locale = useLocale() as Locale;
  const { advanced } = useAdvancedMode();
  const router = useRouter();
  const base = `/api/projects/${projectId}`;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ProfileDetail | null>(null);
  const [classes, setClasses] = useState<Record<ClassKindId, ClassNode[]>>({ activity: [], entity: [], agent: [] });
  const [predicates, setPredicates] = useState<PredicateInfo[]>([]);

  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [targetClass, setTargetClass] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [version, setVersion] = useState<number | null>(null);
  const [removed, setRemoved] = useState<{ row: Row; index: number } | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<number | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Array<{ path: string; message: string }>>([]);
  const dirty = useRef(false);
  const tAuth = useTranslations('Auth');
  const [authProblem, setAuthProblem] = useState<AuthProblem | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const draftKey = `profile:${projectId}:${profileId ?? 'new'}`;
  // Kept across 「サインインし直す」 (always registered: `dirty` is a ref, so the draft is written only when it is set).
  useDraftOnRelogin(draftKey, true, () => (dirty.current ? { version, label, description, targetClass, rows } : null));

  const applyDetail = useCallback((d: ProfileDetail) => {
    setDetail(d);
    setLabel(d.label);
    setDescription(d.description ?? '');
    setTargetClass(d.targetClass);
    setRows(d.properties.map((p) => toRow(p as EditablePropertyShape)));
    setVersion(d.version);
    setConflict(null);
    setFieldErrors([]);
    setRemoved(null);
    dirty.current = false;
  }, []);

  const loadDetail = useCallback(async (): Promise<ProfileDetail | null> => {
    if (!profileId) return null;
    const res = await fetch(`${base}/profiles/${profileId}`, { cache: 'no-store' });
    if (!res.ok) throw new Error((await readError(res)).message);
    const d = (await res.json()).profile as ProfileDetail;
    applyDetail(d);
    return d;
  }, [applyDetail, base, profileId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const [classResults, predRes] = await Promise.all([
          Promise.all(CLASS_KINDS.map((k) => fetch(`${base}/classes?kind=${k}`).then((r) => (r.ok ? r.json() : { classes: [] })))),
          fetch(`${base}/profiles/predicates`).then((r) => (r.ok ? r.json() : { data: [] })),
        ]);
        if (cancelled) return;
        setClasses({ activity: classResults[0].classes, entity: classResults[1].classes, agent: classResults[2].classes });
        setPredicates(predRes.data);
        const d = await loadDetail();
        if (cancelled) return;
        const draft = takeDraft<{ version: number | null; label: string; description: string; targetClass: string; rows: Row[] } | null>(draftKey);
        if (draft && draft.version === (d?.version ?? null)) {
          setLabel(draft.label);
          setDescription(draft.description);
          setTargetClass(draft.targetClass);
          setRows(draft.rows);
          dirty.current = true;
          setDraftRestored(true);
        }
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : t('loadFailed'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [base, draftKey, loadDetail, t]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current && !isLeavingForSignIn()) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const allClasses = useMemo(() => {
    const map = new Map<string, ClassNode & { kind: ClassKindId }>();
    for (const k of CLASS_KINDS) for (const c of classes[k]) if (!map.has(c.uri)) map.set(c.uri, { ...c, kind: k });
    return map;
  }, [classes]);
  const nameOfClass = useCallback((iri: string) => glossaryClassLabel(iri, locale, allClasses.get(iri)?.label), [allClasses, locale]);

  const touch = () => {
    dirty.current = true;
  };
  const update = (key: string, patch: Partial<Row> | ((r: Row) => Row)) => {
    touch();
    setRows((rs) => rs.map((r) => (r.key === key ? (typeof patch === 'function' ? patch(r) : { ...r, ...patch }) : r)));
  };
  const move = (index: number, delta: number) => {
    touch();
    setRows((rs) => {
      const next = [...rs];
      const [r] = next.splice(index, 1);
      next.splice(index + delta, 0, r);
      return next;
    });
  };
  const blankRow = (): Row =>
    withKind({ key: newKey(), uri: null, path: '', name: '', description: '', kind: 'text', kindTouched: false, datatype: null, nodeKind: null, class: '', singleLine: null, options: '', minCount: null, maxCount: 1 }, 'text');
  const addRow = () => {
    touch();
    setRows((rs) => [...rs, blankRow()]);
  };
  const addTemplate = (tpl: FieldTemplate) => {
    touch();
    setRows((rs) => [
      ...rs,
      { ...withKind(blankRow(), tpl.kind), name: tpl.name[locale], path: tpl.path ?? '', kindTouched: true, maxCount: tpl.multiple ? null : 1 },
    ]);
  };
  const removeRow = (index: number) => {
    touch();
    setRemoved({ row: rows[index], index });
    setRows((rs) => rs.filter((_, i) => i !== index));
  };
  const undoRemove = () => {
    if (!removed) return;
    setRows((rs) => [...rs.slice(0, removed.index), removed.row, ...rs.slice(removed.index)]);
    setRemoved(null);
  };

  const onNameChange = (row: Row, name: string) =>
    update(row.key, (r) => {
      const next = { ...r, name };
      const tpl = !r.uri && !r.path && !r.kindTouched ? matchTemplate(name) : null;
      return tpl ? { ...withKind(next, tpl.kind), maxCount: tpl.multiple ? null : 1 } : next;
    });

  const usedPaths = useMemo(() => new Set(rows.map((r) => expandCurie(r.path.trim())).filter(Boolean)), [rows]);
  const duplicatePaths = useMemo(() => {
    const seen = new Map<string, number>();
    for (const r of rows) {
      const p = expandCurie(r.path.trim());
      if (p) seen.set(p, (seen.get(p) ?? 0) + 1);
    }
    return new Set([...seen].filter(([, n]) => n > 1).map(([p]) => p));
  }, [rows]);

  const expandedTarget = expandCurie(targetClass.trim());
  const targetInfo = allClasses.get(expandedTarget);
  const otherProfileForTarget = targetInfo?.profile?.id && targetInfo.profile.id !== profileId ? targetInfo.profile : null;

  const errorsFor = (index: number) => fieldErrors.filter((e) => e.path.startsWith(`properties[${index}].`));
  const clientErrors = useMemo(() => {
    const errs: string[] = [];
    if (!label.trim()) errs.push(t('errors.label'));
    if (!profileId && !targetClass.trim()) errs.push(t('errors.targetClass'));
    rows.forEach((r, i) => {
      if (!r.name.trim() && !r.path.trim()) errs.push(t('errors.fieldName', { n: i + 1 }));
      if (r.kind === 'choice' && optionList(r.options).length === 0) errs.push(t('errors.options', { n: i + 1, name: r.name || '—' }));
    });
    if (duplicatePaths.size) errs.push(t('errors.duplicate'));
    return errs;
  }, [duplicatePaths.size, label, profileId, rows, t, targetClass]);
  const [showClientErrors, setShowClientErrors] = useState(false);

  const save = async () => {
    if (clientErrors.length) {
      setShowClientErrors(true);
      return;
    }
    setSaving(true);
    setSaveError(null);
    setAuthProblem(null);
    setFieldErrors([]);
    const body = {
      ...(profileId ? { version } : {}),
      label,
      description,
      targetClass: targetClass.trim() || null,
      properties: rows.map((r) => ({
        uri: r.uri,
        path: r.path.trim(),
        name: r.name.trim(),
        description: r.description.trim() || null,
        datatype: r.datatype,
        nodeKind: r.nodeKind,
        class: r.nodeKind === IRI_NODE_KIND || r.class ? r.class.trim() || null : null,
        minCount: r.minCount,
        maxCount: r.maxCount,
        singleLine: r.singleLine,
        in: r.kind === 'choice' ? optionList(r.options) : null,
      })),
    };
    try {
      const res = await fetch(profileId ? `${base}/profiles/${profileId}` : `${base}/profiles`, {
        method: profileId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const problem = await authProblemOf(res);
      if (problem) {
        // Login ran out while editing: sign in again (the input comes back), not the API's message.
        setAuthProblem(problem === 'unauthorized' || problem === 'invalid_api_key' ? 'session_expired' : problem);
        return;
      }
      if (!res.ok) {
        const e = await readError(res);
        setSaveError(res.status === 409 ? t('conflict') : e.message);
        setFieldErrors(e.fieldErrors);
        if (res.status === 409) setConflict(e.currentVersion ?? null);
        return;
      }
      dirty.current = false;
      router.push(`/projects/${projectId}/profiles?saved=1`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const reloadLatest = async () => {
    if (dirty.current && !window.confirm(t('reloadConfirm'))) return;
    try {
      await loadDetail();
      setSaveError(null);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t('loadFailed'));
    }
  };

  if (!canWrite) return <ReadOnlyNotice />;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <FaSpinner className="animate-spin text-3xl text-blue-600 dark:text-blue-400 mr-3" />
        <span className="text-gray-600 dark:text-gray-400">{t('loading')}</span>
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-6 text-red-800 dark:text-red-200">{loadError}</div>
    );
  }

  const previewFields: PreviewField[] = rows.map((r) => ({
    key: r.key,
    path: expandCurie(r.path.trim()) || (!r.uri ? matchTemplate(r.name)?.path ?? '' : ''),
    name: r.name,
    description: r.description,
    datatype: r.datatype,
    nodeKind: r.nodeKind,
    class: r.class,
    minCount: r.minCount,
    maxCount: r.maxCount,
    singleLine: r.singleLine,
    in: r.kind === 'choice' ? optionList(r.options) : undefined,
  }));
  const previewKind: ClassKindId = targetInfo?.kind ?? 'entity';
  const historyTemplates = FIELD_TEMPLATES.filter((x) => x.history);
  const otherTemplates = FIELD_TEMPLATES.filter((x) => !x.history);

  const templateChip = (tpl: FieldTemplate) => {
    const added = tpl.path
      ? usedPaths.has(tpl.path) || rows.some((r) => !r.path && !r.uri && matchTemplate(r.name)?.id === tpl.id)
      : rows.some((r) => r.name === tpl.name[locale]);
    return (
      <button
        key={tpl.id}
        type="button"
        disabled={added}
        onClick={() => addTemplate(tpl)}
        className="inline-flex items-center gap-1 min-h-11 px-3 py-2 text-sm rounded-full border border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 disabled:opacity-60 disabled:bg-gray-100 disabled:text-gray-600 disabled:border-gray-300 dark:disabled:bg-gray-700 dark:disabled:text-gray-300"
        title={t('templateKind', { kind: kindName(tpl.kind, locale) })}
      >
        {added ? <FaCheck aria-hidden /> : <FaPlus aria-hidden />}
        {tpl.name[locale]}
        {added && <span className="sr-only">{t('templateAdded')}</span>}
      </button>
    );
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
      <div className="xl:col-span-3 space-y-6 min-w-0">
        {draftRestored && (
          <p role="status" className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 px-4 py-3 text-sm text-amber-900 dark:text-amber-100">
            {tAuth('draftRestored')}
          </p>
        )}
        {/* Basic information */}
        <section className="bg-white dark:bg-gray-800 rounded-lg shadow p-4 sm:p-6 space-y-4">
          <div>
            <label htmlFor="profile-target" className={labelClass}>
              {t('targetClass')} {!profileId && <span className="text-red-600">*</span>}
            </label>
            <select
              id="profile-target"
              className={inputClass}
              value={allClasses.has(expandedTarget) ? expandedTarget : ''}
              onChange={(e) => {
                touch();
                setTargetClass(e.target.value);
                if (!label.trim() && e.target.value) setLabel(nameOfClass(e.target.value));
              }}
            >
              <option value="">{t('chooseClass')}</option>
              {CLASS_KINDS.map((k) => (
                <optgroup key={k} label={kindLabel(k, locale)}>
                  {classes[k].map((c) => (
                    <option key={c.uri} value={c.uri}>
                      {'　'.repeat(Math.max(0, c.depth - 1))}
                      {nameOfClass(c.uri)}
                      {advanced ? `（${shortIri(c.uri)}）` : ''}
                      {c.profile?.id && c.profile.id !== profileId ? t('hasSetting') : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {advanced && (
              <input
                aria-label={t('targetClassIri')}
                className={`${inputClass} mt-2 font-mono text-sm`}
                placeholder={t('targetClassIriPlaceholder')}
                value={targetClass}
                onChange={(e) => {
                  touch();
                  setTargetClass(e.target.value);
                }}
              />
            )}
            {!targetClass.trim() && detail?.suggestedTargetClass && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded p-2 text-amber-900 dark:text-amber-200">
                <FaExclamationTriangle aria-hidden />
                <span>{t('noTargetClass')}</span>
                <button
                  type="button"
                  className="px-3 py-2 rounded bg-amber-700 text-white hover:bg-amber-800"
                  onClick={() => {
                    touch();
                    setTargetClass(detail.suggestedTargetClass!);
                  }}
                >
                  {t('useSuggested', { name: nameOfClass(detail.suggestedTargetClass) })}
                </button>
              </div>
            )}
            {otherProfileForTarget && (
              <p className="mt-2 text-sm bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded p-2 text-amber-900 dark:text-amber-200">
                <FaExclamationTriangle className="inline mr-1" aria-hidden />
                {t('otherProfile', { name: otherProfileForTarget.label ?? t('untitled') })}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="profile-label" className={labelClass}>
              {t('label')} <span className="text-red-600">*</span>
            </label>
            <input
              id="profile-label"
              className={inputClass}
              value={label}
              onChange={(e) => {
                touch();
                setLabel(e.target.value);
              }}
            />
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{t('labelHint')}</p>
          </div>
          <div>
            <label htmlFor="profile-description" className={labelClass}>
              {t('description')}
            </label>
            <textarea
              id="profile-description"
              className={inputClass}
              rows={2}
              value={description}
              onChange={(e) => {
                touch();
                setDescription(e.target.value);
              }}
            />
          </div>
          {fieldErrors
            .filter((e) => e.path === 'targetClass' || e.path === 'label')
            .map((e) => (
              <p key={e.path} className="text-sm text-red-700 dark:text-red-400">
                {e.message}
              </p>
            ))}
        </section>

        {/* Fields */}
        <section className="bg-white dark:bg-gray-800 rounded-lg shadow p-4 sm:p-6 space-y-4">
          <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">{t('fields', { count: rows.length })}</h2>

          <div>
            <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('templatesHistory')}</p>
            <div className="flex flex-wrap gap-2">{historyTemplates.map(templateChip)}</div>
            <details className="mt-2">
              <summary className="cursor-pointer text-sm text-blue-700 dark:text-blue-300 min-h-11 flex items-center">{t('templatesOther')}</summary>
              <div className="flex flex-wrap gap-2 mt-2">{otherTemplates.map(templateChip)}</div>
            </details>
          </div>

          {advanced && (
            <datalist id="profile-predicates">
              {predicates.map((p) => (
                <option key={p.uri} value={p.uri}>
                  {p.label}（{shortIri(p.uri)}）
                </option>
              ))}
            </datalist>
          )}

          {rows.length === 0 && <p className="text-gray-600 dark:text-gray-400">{t('noFields')}</p>}

          <ol className="space-y-4">
            {rows.map((r, i) => {
              const errs = errorsFor(i);
              const isDup = duplicatePaths.has(expandCurie(r.path.trim()));
              const tpl = !r.path && !r.uri ? matchTemplate(r.name) : null;
              const autoTemplate = tpl?.path && !usedPaths.has(tpl.path) ? tpl : null;
              const nameId = `field-name-${r.key}`;
              const kindId = `field-kind-${r.key}`;
              return (
                <li
                  key={r.key}
                  className={`border rounded-lg p-3 sm:p-4 ${errs.length || isDup ? 'border-red-400 dark:border-red-700' : 'border-gray-200 dark:border-gray-700'}`}
                >
                  <div className="flex items-start gap-2">
                    <div className="flex flex-col items-center">
                      <span className="text-sm text-gray-600 dark:text-gray-400">{i + 1}</span>
                      <button type="button" className={iconButton} disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('moveUp', { name: r.name })}>
                        <FaArrowUp />
                      </button>
                      <button
                        type="button"
                        className={iconButton}
                        disabled={i === rows.length - 1}
                        onClick={() => move(i, 1)}
                        aria-label={t('moveDown', { name: r.name })}
                      >
                        <FaArrowDown />
                      </button>
                    </div>

                    <div className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor={nameId} className={labelClass}>
                          {t('fieldName')}
                        </label>
                        <input id={nameId} className={inputClass} value={r.name} onChange={(e) => onNameChange(r, e.target.value)} placeholder={t('fieldNamePlaceholder')} />
                        {autoTemplate && <p className="mt-1 text-sm text-green-800 dark:text-green-300">{t('matchesTemplate', { name: autoTemplate.name[locale] })}</p>}
                      </div>
                      <div>
                        <label htmlFor={kindId} className={labelClass}>
                          {t('valueKind')}
                        </label>
                        <select
                          id={kindId}
                          className={inputClass}
                          value={r.kind}
                          onChange={(e) => update(r.key, (row) => ({ ...withKind(row, e.target.value as ValueKind), kindTouched: true }))}
                        >
                          {VALUE_KINDS.map((k) => (
                            <option key={k.id} value={k.id}>
                              {k.name[locale]}
                            </option>
                          ))}
                          {r.kind === 'other' && <option value="other">{kindName('other', locale)}</option>}
                        </select>
                        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{VALUE_KINDS.find((k) => k.id === r.kind)?.hint[locale]}</p>
                      </div>

                      {r.kind === 'choice' && (
                        <div className="md:col-span-2">
                          <label htmlFor={`field-options-${r.key}`} className={labelClass}>
                            {t('options')}
                          </label>
                          <textarea
                            id={`field-options-${r.key}`}
                            className={inputClass}
                            rows={3}
                            value={r.options}
                            placeholder={t('optionsPlaceholder')}
                            onChange={(e) => update(r.key, { options: e.target.value })}
                          />
                        </div>
                      )}

                      <div className="md:col-span-2">
                        <label htmlFor={`field-desc-${r.key}`} className={labelClass}>
                          {t('fieldDescription')}
                        </label>
                        <input
                          id={`field-desc-${r.key}`}
                          className={inputClass}
                          value={r.description}
                          placeholder={r.kind === 'other' ? t('fieldDescriptionPlaceholder') : DESCRIPTION_EXAMPLES[r.kind][locale]}
                          onChange={(e) => update(r.key, { description: e.target.value })}
                        />
                      </div>

                      <div className="md:col-span-2 flex flex-wrap gap-x-6 gap-y-1 text-gray-800 dark:text-gray-200">
                        <label className="inline-flex items-center gap-2 min-h-11">
                          <input
                            type="checkbox"
                            className="w-5 h-5"
                            checked={(r.minCount ?? 0) >= 1}
                            onChange={(e) => update(r.key, { minCount: e.target.checked ? Math.max(1, r.minCount ?? 1) : null })}
                          />
                          {t('required')}
                        </label>
                        <label className="inline-flex items-center gap-2 min-h-11">
                          <input
                            type="checkbox"
                            className="w-5 h-5"
                            checked={r.maxCount === null || r.maxCount > 1}
                            onChange={(e) =>
                              update(r.key, {
                                maxCount: e.target.checked ? null : 1,
                                minCount: !e.target.checked && (r.minCount ?? 0) > 1 ? 1 : r.minCount,
                              })
                            }
                          />
                          {t('multiple')}
                        </label>
                      </div>

                      {advanced && (
                        <details className="md:col-span-2 rounded border border-gray-200 dark:border-gray-700 p-3" open={isDup || errs.some((e) => /path|datatype|class|nodeKind/.test(e.path))}>
                          <summary className="cursor-pointer text-sm font-medium text-gray-700 dark:text-gray-300">{t('advanced.title')}</summary>
                          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                            <div className="md:col-span-2">
                              <label className="block text-gray-600 dark:text-gray-400 mb-1">{t('advanced.path')}</label>
                              <input
                                list="profile-predicates"
                                className={`${inputClass} font-mono text-sm`}
                                placeholder={t('advanced.pathPlaceholder')}
                                value={r.path}
                                onChange={(e) => update(r.key, { path: e.target.value })}
                              />
                              {isDup && <p className="mt-1 text-red-700 dark:text-red-400">{t('errors.duplicate')}</p>}
                            </div>
                            <div>
                              <label className="block text-gray-600 dark:text-gray-400 mb-1">{t('advanced.datatype')}</label>
                              <select
                                className={`${inputClass} text-sm`}
                                value={r.nodeKind === IRI_NODE_KIND || r.class ? LINK : r.datatype ?? ''}
                                onChange={(e) =>
                                  update(r.key, (row) => {
                                    const v = e.target.value;
                                    const next = v === LINK ? { ...row, nodeKind: IRI_NODE_KIND, datatype: null } : { ...row, datatype: v || null, nodeKind: null, class: '' };
                                    return { ...next, kind: kindOfShape({ ...next, in: optionList(next.options) }), kindTouched: true };
                                  })
                                }
                              >
                                <option value="">—</option>
                                {KNOWN_DATATYPES.map((d) => (
                                  <option key={d.iri} value={d.iri}>
                                    {d.label}
                                  </option>
                                ))}
                                <option value={LINK}>{t('advanced.link')}</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-gray-600 dark:text-gray-400 mb-1">{t('advanced.class')}</label>
                              <input
                                className={`${inputClass} font-mono text-sm`}
                                value={r.class}
                                placeholder="prov:Entity"
                                onChange={(e) => update(r.key, (row) => ({ ...row, class: e.target.value, kind: kindOfShape({ ...row, class: expandCurie(e.target.value) }), kindTouched: true }))}
                              />
                            </div>
                            <p className="md:col-span-2 text-gray-600 dark:text-gray-400">
                              sh:minCount {r.minCount ?? 0} / sh:maxCount {r.maxCount ?? '—'}
                              {r.singleLine === false ? ' / dash:singleLine false' : ''}
                              {r.nodeKind && r.nodeKind !== IRI_NODE_KIND ? ` / sh:nodeKind ${shortIri(r.nodeKind)}` : ''}
                              {r.uri ? ` / ${r.uri}` : ''}
                            </p>
                          </div>
                        </details>
                      )}

                      {errs.map((e) => (
                        <p key={e.path + e.message} className="md:col-span-2 text-sm text-red-700 dark:text-red-400">
                          {e.message}
                        </p>
                      ))}
                    </div>

                    <button type="button" className={`${iconButton} text-red-700 dark:text-red-400`} onClick={() => removeRow(i)} aria-label={t('removeField', { name: r.name || i + 1 })}>
                      <FaTrash />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>

          {removed && (
            <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg bg-gray-800 text-white px-4 py-2">
              <span>{t('removed', { name: removed.row.name || t('untitledField') })}</span>
              <button type="button" onClick={undoRemove} className="inline-flex items-center gap-2 min-h-11 px-3 rounded bg-white text-gray-900 font-medium hover:bg-gray-100">
                <FaUndo aria-hidden /> {t('undo')}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-2 min-h-11 px-4 py-2 border border-blue-600 text-blue-700 dark:text-blue-300 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/30"
          >
            <FaPlus aria-hidden /> {t('addField')}
          </button>
        </section>

        {/* Save */}
        <div className="space-y-3">
          {showClientErrors && clientErrors.length > 0 && (
            <div role="alert" className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 text-red-800 dark:text-red-200">
              <p className="font-medium">{t('fixBeforeSave', { count: clientErrors.length })}</p>
              <ul className="list-disc list-inside text-sm mt-1">
                {clientErrors.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
          {authProblem && <ReloginPrompt problem={authProblem} draft />}
          {saveError && (
            <div role="alert" className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 text-red-800 dark:text-red-200">
              <p>{saveError}</p>
              {conflict !== null && (
                <button type="button" onClick={reloadLatest} className="mt-2 min-h-11 px-3 rounded bg-red-700 text-white hover:bg-red-800">
                  {t('reloadLatest')}
                </button>
              )}
            </div>
          )}
          {detail && detail.missingPropertyShapes.length > 0 && advanced && (
            <p className="text-sm text-amber-800 dark:text-amber-300">{t('missingShapes', { count: detail.missingPropertyShapes.length })}</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="inline-flex items-center gap-2 min-h-11 px-5 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
            >
              {saving ? <FaSpinner className="animate-spin" aria-hidden /> : <FaSave aria-hidden />}
              {profileId ? t('save') : t('create')}
            </button>
            <Link href={`/projects/${projectId}/profiles`} className="min-h-11 inline-flex items-center px-4 py-2 text-gray-700 dark:text-gray-300 hover:underline">
              {t('cancel')}
            </Link>
            {advanced && version !== null && <span className="text-sm text-gray-600 dark:text-gray-400">{t('version', { version })}</span>}
          </div>
        </div>
      </div>

      {/* Live preview */}
      <aside className="xl:col-span-2 min-w-0">
        <div className="xl:sticky xl:top-4 bg-white dark:bg-gray-800 rounded-lg shadow p-4 sm:p-6">
          <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100">{t('preview')}</h2>
          <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">{t('previewHint')}</p>
          <FormPreview projectId={projectId} label={label} targetClass={expandedTarget} kind={previewKind} fields={previewFields} />
        </div>
      </aside>
    </div>
  );
}
