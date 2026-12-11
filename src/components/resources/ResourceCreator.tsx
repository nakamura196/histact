'use client';

import { ReadOnlyNotice, useCanWrite } from '@/components/layout/ProjectAccess';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from '@/lib/navigation';
import { useTranslations } from 'use-intl';
import { FaExchangeAlt, FaPlus, FaSpinner } from 'react-icons/fa';
import { Link, useRouter } from '@/i18n/routing';
import { resourceHref } from '@/lib/store/links';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { UI_TERMS, classHint, classLabel, kindLabel } from '@/lib/ui/glossary';
import type { Profile } from '@/types/activity';
import ResourceFields from './ResourceFields';
import { ApiError, fetchProfile, invalidateProjectResources, loadClassOptions, resourcesApi, type ClassOption } from './lib/api';
import { buildFields, changedPaths, emptyRows, isIri, toValues, validateRows, type FormRows, type RowError } from './lib/fields';
import { KIND_INFO, compactIri, resourceLabel } from './lib/labels';
import { PROV_USED } from './UsedInWork';
import type { EditableKind } from './lib/types';
import ErrorSummary, { focusError, incompleteDateErrors } from './forms/ErrorSummary';
import KindChooser, { CUSTOM_CLASS, withDefaultClasses } from './forms/KindChooser';
import { useFormLocale, useFormResources } from './forms/hooks';
import { useInlineCreated } from './forms/InlineCreatedGuard';
import { BackLink, Card, ErrorBox, KindIcon, Loading, NoticeBox, Page, buttonClass } from './ui';
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard';
import { ReloginPrompt, authProblemOfError, type AuthProblem } from '@/components/layout/ReloginPrompt';
import { takeDraft, useDraftOnRelogin } from './forms/draft';

/** Input kept across 「サインインし直す」. */
type CreateDraft = { choice: string; customIri: string; classIri: string; rows: FormRows };

export default function ResourceCreator({ projectId, kind }: { projectId: string; kind: EditableKind }) {
  const canWrite = useCanWrite();
  const router = useRouter();
  const t = useTranslations('FormsCreator');
  const tKind = useTranslations('FormsKind');
  const tErr = useTranslations('FormsErrors');
  const tAuth = useTranslations('Auth');
  const locale = useFormLocale();
  const { advanced } = useAdvancedMode();
  const info = KIND_INFO[kind];
  const { index, add } = useFormResources(projectId);
  const inline = useInlineCreated(projectId);
  const [classes, setClasses] = useState<ClassOption[] | null>(null);
  const [classError, setClassError] = useState<string | null>(null);
  const [choice, setChoice] = useState('');
  const [choosing, setChoosing] = useState(true);
  const [customIri, setCustomIri] = useState('');
  const [profileState, setProfileState] = useState<{ classIri: string; profile: Profile | null } | null>(null);
  const [rows, setRows] = useState<FormRows>({});
  const [errors, setErrors] = useState<RowError[]>([]);
  const [saving, setSaving] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const [authProblem, setAuthProblem] = useState<AuthProblem | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  /** A draft waiting for its form to load (rows are applied once the class's form is known). */
  const pendingDraft = useRef<CreateDraft | null>(null);
  const draftKey = `create:${projectId}:${kind}`;
  const listHref = `/projects/${projectId}/${info.segment}`;
  /** ?used=<IRI> (「この記録を使った作業を記録する」 on a source's page) fills in 使った史料. */
  const usedParam = useSearchParams().get('used');
  const usedPreset = kind === 'activity' && usedParam && isIri(usedParam) ? usedParam : null;
  const usedPresetLabel = usedPreset ? (index.byUri.get(usedPreset) ? resourceLabel(index.byUri.get(usedPreset)!) : null) : null;

  useEffect(() => {
    let alive = true;
    loadClassOptions(projectId, kind)
      .then((c) => {
        if (!alive) return;
        const options = withDefaultClasses(kind, c);
        setClasses(options);
        const draft = takeDraft<CreateDraft>(draftKey);
        if (draft) {
          pendingDraft.current = draft;
          setChoice(draft.choice);
          setCustomIri(draft.customIri);
          setChoosing(false);
          return;
        }
        // ?type=<classIri> (from a class list page) preselects the class.
        const preset = new URLSearchParams(window.location.search).get('type');
        if (preset) {
          if (options.some((o) => o.uri === preset)) {
            setChoice(preset);
            setChoosing(false);
          } else if (isIri(preset)) {
            setChoice(CUSTOM_CLASS);
            setCustomIri(preset);
            setChoosing(false);
          }
        }
      })
      .catch((err) => alive && setClassError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
    // draftKey follows projectId / kind
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, kind]);

  const classIri = choice === CUSTOM_CLASS ? customIri.trim() : choice;
  const classReady = !!classIri && isIri(classIri);

  useEffect(() => {
    if (!classReady) return;
    let alive = true;
    fetchProfile(projectId, classIri).then((profile) => {
      if (!alive) return;
      setProfileState({ classIri, profile });
      const initial = emptyRows(buildFields(profile, kind, locale));
      if (usedPreset && initial[PROV_USED]) initial[PROV_USED] = [{ value: usedPreset }];
      const draft = pendingDraft.current;
      if (draft && draft.classIri === classIri) {
        pendingDraft.current = null;
        setRows(draft.rows);
        setDraftRestored(true);
      } else {
        setRows(initial);
      }
      setErrors([]);
    });
    return () => {
      alive = false;
    };
  }, [projectId, kind, classIri, classReady, locale, usedPreset]);

  const profileLoaded = profileState?.classIri === classIri && classReady;
  const profile = profileLoaded ? profileState.profile : null;
  const fields = useMemo(() => (profileLoaded ? buildFields(profile, kind, locale) : []), [profileLoaded, profile, kind, locale]);
  const dirty = profileLoaded && changedPaths(fields, emptyRows(fields), rows).some((p) => !(usedPreset && p === PROV_USED && rows[p]?.length === 1 && rows[p][0].value === usedPreset));
  const confirmLeave = useUnsavedChangesGuard(dirty && !saving);
  useDraftOnRelogin(draftKey, dirty, () => ({ choice, customIri, classIri, rows }) satisfies CreateDraft);
  const selected = classes?.find((c) => c.uri === choice);

  const showErrors = (list: RowError[]) => {
    setErrors(list);
    requestAnimationFrame(() => {
      const first = list.find((e) => fields.some((f) => f.path === e.path));
      if (!first || !focusError(first)) summaryRef.current?.focus();
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileLoaded) return;
    const clientErrors = [...validateRows(fields, rows, tErr), ...incompleteDateErrors(e.currentTarget as HTMLElement, tErr)];
    if (clientErrors.length) {
      showErrors(clientErrors);
      return;
    }
    setErrors([]);
    setAuthProblem(null);
    setSaving(true);
    try {
      const values = toValues(fields, rows);
      // The form of this kind has no 使った史料 field: still record the source the page was opened from.
      if (usedPreset && !fields.some((f) => f.path === PROV_USED)) values[PROV_USED] = [{ value: usedPreset, type: 'uri' }];
      const { resource } = await resourcesApi.create(projectId, { kind, types: [classIri], values });
      invalidateProjectResources(projectId);
      router.push(resourceHref(projectId, resource));
    } catch (err) {
      setSaving(false);
      const problem = authProblemOfError(err);
      if (problem) setAuthProblem(problem);
      else if (err instanceof ApiError && err.body.fieldErrors?.length) showErrors(err.body.fieldErrors);
      else showErrors([{ path: '', message: `${tErr('createFailed')}: ${err instanceof Error ? err.message : String(err)}` }]);
    }
  };

  if (!canWrite) {
    return (
      <Page>
        <ReadOnlyNotice />
      </Page>
    );
  }

  const chosenName = choice === CUSTOM_CLASS ? compactIri(customIri) : classLabel(choice, locale, selected?.label);
  const chosenHint = choice && choice !== CUSTOM_CLASS ? classHint(choice, locale) : undefined;

  return (
    <Page
      back={
        <BackLink href={listHref} onClick={(e) => inline.leave(e, listHref, confirmLeave)}>
          {t('back', { kinds: kindLabel(kind, locale) })}
        </BackLink>
      }
    >
      <Card>
        <div className="mb-6">
          <div className="flex items-center gap-3 mb-2">
            <KindIcon kind={kind} className="text-blue-600 dark:text-blue-400 text-2xl" />
            <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">{t('title', { kind: kindLabel(kind, locale, true) })}</h1>
          </div>
          <p className="text-gray-700 dark:text-gray-300">{t('lead')}</p>
          {usedPreset && (
            <p className="mt-3 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 px-3 py-2 text-sm text-blue-950 dark:text-blue-50" data-testid="used-preset">
              {usedPresetLabel ? t('usedPreset', { name: usedPresetLabel }) : t('usedPresetUnnamed')}
            </p>
          )}
        </div>

        <section className="mb-8 space-y-3" aria-labelledby="kind-heading">
          <h2 id="kind-heading" className="text-lg font-semibold text-gray-800 dark:text-gray-100">
            {tKind('label')}
            <span className="ml-2 text-xs font-medium px-1.5 py-0.5 rounded bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300 align-middle">
              {UI_TERMS.required[locale]}
            </span>
          </h2>
          {classError && <ErrorBox message={tKind('error', { message: classError })} />}
          {!classes && !classError && <Loading text={tKind('loading')} />}
          {classes && choosing && (
            <>
              <p className="text-sm text-gray-600 dark:text-gray-400">{tKind('choose')}</p>
              <KindChooser
                kind={kind}
                classes={classes}
                value={choice}
                customIri={customIri}
                onChange={(next) => {
                  if (next !== choice && !confirmLeave()) return;
                  setChoice(next);
                  if (next !== CUSTOM_CLASS) setChoosing(false);
                }}
                onCustomIriChange={setCustomIri}
              />
            </>
          )}
          {classes && !choosing && choice && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-blue-600 bg-blue-50 dark:bg-blue-900/30 px-4 py-3">
              <div className="flex-1 min-w-0">
                <p className="text-base font-medium text-gray-900 dark:text-gray-100">{chosenName}</p>
                {chosenHint && <p className="text-sm text-gray-600 dark:text-gray-400">{chosenHint}</p>}
                {advanced && choice !== CUSTOM_CLASS && <code className="text-xs text-gray-500 break-all">{compactIri(choice)}</code>}
              </div>
              <button type="button" className={`${buttonClass.secondary} min-h-11`} onClick={() => setChoosing(true)}>
                <FaExchangeAlt aria-hidden /> {tKind('change')}
              </button>
            </div>
          )}
        </section>

        {classReady && !profileLoaded && <Loading text={t('loadingForm')} />}

        {profileLoaded && draftRestored && (
          <div className="mb-6">
            <NoticeBox tone="warn">{tAuth('draftRestored')}</NoticeBox>
          </div>
        )}

        {profileLoaded && (
          <form onSubmit={handleSubmit} className="space-y-8" noValidate>
            <ResourceFields
              profileSettingsHref={`/projects/${projectId}/profiles`}
              projectId={projectId}
              profile={profile}
              fields={fields}
              rows={rows}
              onChange={setRows}
              errors={errors}
              index={index}
              onCreated={(r) => {
                add(r);
                inline.track(r);
              }}
              onFieldEdited={(path) => setErrors((prev) => (prev.some((e) => e.path === path) ? prev.filter((e) => e.path !== path) : prev))}
            />
            <div className="pt-6 border-t border-gray-200 dark:border-gray-700 space-y-4">
              {authProblem && <ReloginPrompt problem={authProblem} draft />}
              <ErrorSummary ref={summaryRef} errors={errors} />
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={saving} className={`${buttonClass.primary} min-h-11`}>
                  {saving ? <FaSpinner className="animate-spin" aria-hidden /> : <FaPlus aria-hidden />}
                  {saving ? t('saving') : t('submit')}
                </button>
                <Link href={listHref} className={`${buttonClass.secondary} min-h-11`} onClick={(e) => inline.leave(e, listHref, confirmLeave)}>
                  {t('cancel')}
                </Link>
                {inline.dialog}
              </div>
            </div>
          </form>
        )}
      </Card>
    </Page>
  );
}
