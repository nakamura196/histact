'use client';

import { ReadOnlyNotice, useCanWrite } from '@/components/layout/ProjectAccess';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { FaHistory, FaSave, FaSpinner, FaUndo } from 'react-icons/fa';
import { Link, useRouter } from '@/i18n/routing';
import { ASSOCIATED_MEDIA, associatedMediaUris } from '@/lib/attachments/model';
import { resourceHref, resourceHistoryHref } from '@/lib/store/links';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { UI_TERMS, classLabel, kindLabel } from '@/lib/ui/glossary';
import type { Profile } from '@/types/activity';
import DeleteResourceButton from './DeleteResourceButton';
import ResourceFields from './ResourceFields';
import { ApiError, fetchProfile, invalidateProjectResources, loadResource, resourcesApi } from './lib/api';
import type { MergeChoice } from '@/lib/store/merge-values';
import { buildFields, changedPaths, extraPredicates, rowsFromProps, toValues, validateRows, type FormRows, type RowError } from './lib/fields';
import { KIND_INFO, compactIri, isEditableKind, resourceLabel } from './lib/labels';
import type { ApiResource, EditableKind } from './lib/types';
import ErrorSummary, { focusError, incompleteDateErrors } from './forms/ErrorSummary';
import { useFormLocale, useFormResources } from './forms/hooks';
import { useInlineCreated } from './forms/InlineCreatedGuard';
import MergePanel, { type MergeState } from './forms/conflict/MergePanel';
import { loadLatest, mergeWithLatest, mergedFormRows } from './forms/conflict/merge';
import { BackLink, Card, ErrorBox, KindIcon, Loading, NoticeBox, Page, TypeBadge, buttonClass } from './ui';
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard';
import { ReloginPrompt, authProblemOfError, type AuthProblem } from '@/components/layout/ReloginPrompt';
import { takeDraft, useDraftOnRelogin } from './forms/draft';

type Loaded = { resource: ApiResource; profile: Profile | null; initial: FormRows };
/** What the merge after a 409 did, shown until the user saves or edits on. */
type MergeNotice = { version: number; taken: string[]; kept: string[] };
/** Input kept across 「サインインし直す」; used only when the record is still at `version`. */
type EditDraft = { version: number; rows: FormRows };

export default function ResourceEditor({ projectId, resourceId, kind: routeKind }: { projectId: string; resourceId: string; kind: EditableKind }) {
  const canWrite = useCanWrite();
  const router = useRouter();
  const t = useTranslations('FormsEditor');
  const tMerge = useTranslations('FormsConflict');
  const tErr = useTranslations('FormsErrors');
  const tAuth = useTranslations('Auth');
  const locale = useFormLocale();
  const { advanced } = useAdvancedMode();
  const { index, add } = useFormResources(projectId);
  const inline = useInlineCreated(projectId);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [rows, setRows] = useState<FormRows>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<RowError[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState<MergeState | null>(null);
  const [mergeNotice, setMergeNotice] = useState<MergeNotice | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [authProblem, setAuthProblem] = useState<AuthProblem | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const draftKey = `edit:${projectId}:${resourceId}`;
  const summaryRef = useRef<HTMLDivElement>(null);

  const kind = loaded && isEditableKind(loaded.resource.kind) ? loaded.resource.kind : routeKind;
  const info = KIND_INFO[kind];

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const resource = await loadResource(projectId, resourceId);
        const profile = resource.types[0] ? await fetchProfile(projectId, resource.types[0]) : null;
        const resourceKind = isEditableKind(resource.kind) ? resource.kind : routeKind;
        const initial = rowsFromProps(buildFields(profile, resourceKind, locale), resource.props, locale);
        if (!alive) return;
        setLoaded({ resource, profile, initial });
        const draft = takeDraft<EditDraft>(draftKey);
        const useDraft = draft?.version === resource.version;
        setRows(useDraft ? draft.rows : initial);
        setDraftRestored(useDraft);
        setAuthProblem(null);
        setErrors([]);
        setConflict(null);
        setMergeNotice(null);
        setLoadError(null);
      } catch (err) {
        if (alive) setLoadError(err instanceof Error ? err.message : t('loadFailed'));
      }
    })();
    return () => {
      alive = false;
    };
    // locale is read once per load; switching language reloads the page anyway
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, resourceId, routeKind, reloadKey]);

  const fields = useMemo(() => (loaded ? buildFields(loaded.profile, kind, locale) : []), [loaded, kind, locale]);
  const changed = useMemo(() => (loaded ? changedPaths(fields, loaded.initial, rows) : []), [fields, loaded, rows]);
  const dirty = changed.length > 0;
  const merge = useMemo(
    () => (loaded && conflict?.state === 'ready' ? mergeWithLatest(fields, loaded.initial, rows, conflict.latest.rows) : []),
    [fields, loaded, rows, conflict]
  );
  const confirmLeave = useUnsavedChangesGuard(dirty && !saving);
  useDraftOnRelogin(draftKey, dirty && !!loaded, () => ({ version: loaded?.resource.version, rows }) satisfies Partial<EditDraft>);

  const restoreSaved = useCallback(() => {
    if (dirty && !window.confirm(t('restoreConfirm'))) return;
    setLoaded(null);
    setMessage(null);
    setErrors([]);
    setReloadKey((k) => k + 1);
  }, [dirty, t]);

  const detailHref = loaded ? resourceHref(projectId, loaded.resource) : `/projects/${projectId}/${info.segment}`;

  const showErrors = (list: RowError[]) => {
    setErrors(list);
    requestAnimationFrame(() => {
      const first = list.find((e) => fields.some((f) => f.path === e.path));
      if (!first || !focusError(first)) summaryRef.current?.focus();
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loaded) return;
    setMessage(null);
    setAuthProblem(null);
    if (!dirty) {
      setErrors([]);
      setMessage(t('noChanges'));
      return;
    }
    const clientErrors = [...validateRows(fields, rows, tErr, { requiredFor: changed }), ...incompleteDateErrors(e.currentTarget as HTMLElement, tErr)];
    if (clientErrors.length) {
      showErrors(clientErrors);
      return;
    }
    setErrors([]);

    const values = toValues(fields, rows, changed);
    setSaving(true);
    try {
      const { resource } = await resourcesApi.update(projectId, loaded.resource.id, { version: loaded.resource.version, values });
      invalidateProjectResources(projectId);
      setLoaded({ ...loaded, initial: rows });
      router.push(resourceHref(projectId, resource));
    } catch (err) {
      const problem = authProblemOfError(err);
      if (problem) {
        // Login ran out while editing: offer sign-in (the input comes back afterwards), not the API's message.
        setAuthProblem(problem);
      } else if (err instanceof ApiError && err.status === 409) {
        // Keep the input; read the latest version and merge field by field (U-19).
        const baseVersion = loaded.resource.version;
        setConflict({ state: 'loading', currentVersion: err.body.currentVersion });
        loadLatest(projectId, loaded.resource.id, baseVersion, fields, locale).then(
          (latest) => setConflict({ state: 'ready', latest }),
          (loadErr) => setConflict({ state: 'failed', currentVersion: err.body.currentVersion, message: loadErr instanceof Error ? loadErr.message : String(loadErr) })
        );
      } else if (err instanceof ApiError && err.body.fieldErrors?.length) {
        showErrors(err.body.fieldErrors);
      } else {
        showErrors([{ path: '', message: `${tErr('saveFailed')}: ${err instanceof Error ? err.message : String(err)}` }]);
      }
    } finally {
      setSaving(false);
    }
  };

  const applyMerge = (choices: Record<string, MergeChoice>) => {
    if (!loaded || conflict?.state !== 'ready') return;
    const next = mergedFormRows(fields, merge, choices);
    if (!next) return;
    const { latest } = conflict;
    const pick = (status: string, choice: MergeChoice) =>
      merge.filter((m) => m.status === status || (m.status === 'conflict' && choices[m.path] === choice)).map((m) => m.path);
    // The latest version becomes what was loaded; the merged input is what is left to save.
    setLoaded({ ...loaded, resource: latest.resource, initial: latest.rows });
    setRows(next);
    setConflict(null);
    setErrors([]);
    setMessage(null);
    setDraftRestored(false);
    setMergeNotice({ version: latest.resource.version, taken: pick('theirs', 'theirs'), kept: pick('mine', 'mine') });
    requestAnimationFrame(() => document.getElementById('merge-applied')?.focus());
  };

  const reloadLatest = () => {
    setLoaded(null);
    setReloadKey((k) => k + 1);
  };

  const back = (
    <BackLink href={detailHref} onClick={(e) => inline.leave(e, detailHref, confirmLeave)}>
      {t('back')}
    </BackLink>
  );

  if (loadError) {
    return (
      <Page back={back}>
        <ErrorBox message={loadError} />
      </Page>
    );
  }
  if (!loaded) {
    return (
      <Page back={back}>
        <Loading text={t('loading')} />
      </Page>
    );
  }

  if (!canWrite) {
    return (
      <Page back={back}>
        <ReadOnlyNotice />
      </Page>
    );
  }

  const { resource, profile } = loaded;
  const fieldLabel = (path: string) => fields.find((f) => f.path === path)?.label ?? (advanced ? compactIri(path) : null);
  const attachmentCount = associatedMediaUris(resource.props).length;

  return (
    <Page back={back}>
      <Card>
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <KindIcon kind={kind} className="text-blue-600 dark:text-blue-400 text-2xl" />
              <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">{t('title', { kind: kindLabel(kind, locale, true) })}</h1>
            </div>
            <p className="text-gray-800 dark:text-gray-200 text-lg">{resourceLabel(resource)}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
              {resource.types.map((type) => (
                <TypeBadge key={type}>{classLabel(type, locale)}</TypeBadge>
              ))}
              <span>{UI_TERMS.version[locale](resource.version)}</span>
              {advanced && <code className="break-all text-xs">{resource.uri}</code>}
            </div>
          </div>
          <Link href={resourceHistoryHref(projectId, resource)} className={`${buttonClass.secondary} min-h-11`} onClick={(e) => confirmLeave(e)}>
            <FaHistory aria-hidden /> {t('history')}
          </Link>
        </div>

        {conflict && (
          <div className="mb-6">
            <MergePanel
              projectId={projectId}
              locale={locale}
              loadedVersion={resource.version}
              conflict={conflict}
              merge={merge}
              fields={fields}
              index={index}
              onApply={applyMerge}
              onReload={reloadLatest}
            />
          </div>
        )}

        {mergeNotice && !conflict && (
          <div className="mb-6" id="merge-applied" tabIndex={-1} data-merge-applied>
            <NoticeBox tone="ok">
              <p>{tMerge('applied', { version: UI_TERMS.version[locale](mergeNotice.version) })}</p>
              {mergeNotice.kept.length > 0 && <p className="mt-1">{tMerge('appliedKept', { fields: mergeNotice.kept.map((p) => fieldLabel(p) ?? '').join(locale === 'ja' ? '、' : ', ') })}</p>}
              {mergeNotice.taken.length > 0 && <p className="mt-1">{tMerge('appliedTaken', { fields: mergeNotice.taken.map((p) => fieldLabel(p) ?? '').join(locale === 'ja' ? '、' : ', ') })}</p>}
            </NoticeBox>
          </div>
        )}

        {draftRestored && (
          <div className="mb-6">
            <NoticeBox tone="warn">{tAuth('draftRestored')}</NoticeBox>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-8" noValidate>
          <ResourceFields
            profileSettingsHref={`/projects/${projectId}/profiles`}
            projectId={projectId}
            profile={profile}
            fields={fields}
            rows={rows}
            onChange={(next) => {
              setRows(next);
              setMessage(null);
            }}
            errors={errors}
            index={index}
            onCreated={(r) => {
              add(r);
              inline.track(r);
            }}
            onFieldEdited={(path) => setErrors((prev) => (prev.some((e) => e.path === path) ? prev.filter((e) => e.path !== path) : prev))}
            extras={extraPredicates(fields, resource.props).filter(([p]) => p !== ASSOCIATED_MEDIA)}
          />

          {attachmentCount > 0 && (
            <NoticeBox>
              {t.rich('attachments', {
                count: attachmentCount,
                link: (chunks) => (
                  <Link href={detailHref} className="underline" onClick={(e) => confirmLeave(e)}>
                    {chunks}
                  </Link>
                ),
              })}
            </NoticeBox>
          )}

          <div className="pt-6 border-t border-gray-200 dark:border-gray-700 space-y-4">
            {message && <NoticeBox>{message}</NoticeBox>}
            {authProblem && <ReloginPrompt problem={authProblem} draft />}
            <ErrorSummary ref={summaryRef} errors={errors} />
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={saving || !!conflict} className={`${buttonClass.primary} min-h-11`}>
                {saving ? <FaSpinner className="animate-spin" aria-hidden /> : <FaSave aria-hidden />}
                {saving ? t('saving') : t('save')}
              </button>
              <Link href={detailHref} className={`${buttonClass.secondary} min-h-11`} onClick={(e) => inline.leave(e, detailHref, confirmLeave)}>
                {t('cancel')}
              </Link>
              {inline.dialog}
              <button type="button" className={`${buttonClass.secondary} min-h-11`} onClick={restoreSaved} disabled={saving || !dirty}>
                <FaUndo aria-hidden /> {UI_TERMS.restoreSaved[locale]}
              </button>
            </div>
            <p className="text-sm text-gray-600 dark:text-gray-400" aria-live="polite">
              {dirty ? t('unsaved', { fields: changed.map((p) => fieldLabel(p) ?? '').join(locale === 'ja' ? '、' : ', ') }) : message === t('noChanges') ? null : t('noChanges')}
            </p>
          </div>
        </form>

        <div className="mt-8 pt-6 border-t border-gray-200 dark:border-gray-700">
          <DeleteResourceButton projectId={projectId} resource={resource} kind={kind} />
        </div>
      </Card>
    </Page>
  );
}
