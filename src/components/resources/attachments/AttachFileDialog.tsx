'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { FaCheck, FaChevronRight, FaCloudUploadAlt, FaFolder, FaHdd, FaSpinner, FaTimes } from 'react-icons/fa';
import { formatBytes } from '@/lib/attachments/model';
import type { OSFFile, OSFStorage } from '@/types/osf';
import { buttonClass } from '../ui';
import { AttachError, listFolder, listStorages, registerFile, updateMediaLinks, uploadToRdm } from './api';
import AttachProblem from './AttachProblem';
import { FileIcon } from './FileIcon';
import { FileThumb } from './FilePreview';

export type AttachTab = 'computer' | 'rdm';

type Item = { key: string; file: File; status: 'waiting' | 'uploading' | 'done' | 'error'; error?: unknown };

const isAuthError = (err: unknown) =>
  err instanceof AttachError && (err.status === 401 || (err.status === 403 && err.code === 'rdm_token_required'));


let itemSeq = 0;
const toItems = (files: File[]): Item[] => files.map((file) => ({ key: `${++itemSeq}`, file, status: 'waiting' }));

/**
 * 「ファイルを添付」 dialog. Files from the computer are saved to the project's
 * GakuNin RDM storage first; files already in RDM are picked from its folders.
 * Either way the record only gets a link (schema:associatedMedia).
 */
export default function AttachFileDialog({
  projectId,
  resourceId,
  initialTab = 'computer',
  initialFiles = [],
  attachedFileIds,
  onClose,
  onChanged,
}: {
  projectId: string;
  resourceId: string;
  initialTab?: AttachTab;
  initialFiles?: File[];
  /** RDM file ids already attached to the record (shown as 添付済み). */
  attachedFileIds: Set<string>;
  onClose: () => void;
  /** Called after links were added (the record got a new version). */
  onChanged: () => void;
}) {
  const t = useTranslations('DetailAttach');
  const tc = useTranslations('DetailCommon');
  const [tab, setTab] = useState<AttachTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/40 p-2 sm:p-4" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="attach-dialog-title"
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white dark:bg-gray-800 rounded-lg shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <h2 id="attach-dialog-title" className="text-lg font-semibold text-gray-800 dark:text-gray-100">
            {t('attach')}
          </h2>
          <button
            type="button"
            onClick={close}
            disabled={busy}
            className="inline-flex items-center justify-center min-h-11 min-w-11 text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 disabled:opacity-40"
            aria-label={tc('close')}
          >
            <FaTimes aria-hidden />
          </button>
        </div>
        <div className="px-4 sm:px-6 pt-4">
          <div role="tablist" className="grid grid-cols-2 gap-1 p-1 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm">
            {(
              [
                ['computer', t('tabComputer')],
                ['rdm', t('tabRdm')],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                disabled={busy}
                onClick={() => setTab(key)}
                className={`min-h-11 px-2 py-2 rounded-md transition-colors ${
                  tab === key ? 'bg-white dark:bg-gray-800 shadow text-blue-700 dark:text-blue-300 font-medium' : 'text-gray-600 dark:text-gray-300 hover:text-gray-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="px-4 sm:px-6 py-4">
          {tab === 'computer' ? (
            <ComputerTab projectId={projectId} resourceId={resourceId} initialFiles={initialFiles} busy={busy} setBusy={setBusy} onClose={onClose} onChanged={onChanged} />
          ) : (
            <RdmTab projectId={projectId} resourceId={resourceId} attachedFileIds={attachedFileIds} busy={busy} setBusy={setBusy} onClose={onClose} onChanged={onChanged} />
          )}
        </div>
      </div>
    </div>
  );
}

type TabProps = {
  projectId: string;
  resourceId: string;
  busy: boolean;
  setBusy: (b: boolean) => void;
  onClose: () => void;
  onChanged: () => void;
};

function ComputerTab({ projectId, resourceId, initialFiles, busy, setBusy, onClose, onChanged }: TabProps & { initialFiles: File[] }) {
  const t = useTranslations('DetailAttach');
  const tc = useTranslations('DetailCommon');
  const [items, setItems] = useState<Item[]>(() => toItems(initialFiles));
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const addFiles = (files: File[]) => {
    if (files.length) setItems((prev) => [...prev, ...toItems(files)]);
  };
  const setItem = (key: string, patch: Partial<Item>) => setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));

  const run = async () => {
    setBusy(true);
    setProblem(null);
    const uris: string[] = [];
    let failed = false;
    for (const it of items) {
      if (it.status === 'done') continue;
      setItem(it.key, { status: 'uploading', error: undefined });
      try {
        const fileId = await uploadToRdm(projectId, it.file);
        const media = await registerFile(projectId, fileId);
        uris.push(media.uri);
        setItem(it.key, { status: 'done' });
      } catch (err) {
        failed = true;
        setItem(it.key, { status: 'error', error: err });
        if (isAuthError(err)) {
          setProblem(err);
          break;
        }
      }
    }
    if (uris.length) {
      try {
        await updateMediaLinks(projectId, resourceId, { add: uris });
        onChanged();
      } catch (err) {
        failed = true;
        setProblem(err);
      }
    }
    setBusy(false);
    if (!failed) onClose();
  };

  const pending = items.filter((it) => it.status !== 'done').length;

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!busy) addFiles(Array.from(e.dataTransfer.files));
        }}
        className={`flex flex-col items-center justify-center gap-2 text-center border-2 border-dashed rounded-lg px-4 py-6 ${
          dragging ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-gray-300 dark:border-gray-600'
        }`}
      >
        <FaCloudUploadAlt className="text-4xl text-blue-500 dark:text-blue-400" aria-hidden />
        <p className="text-sm text-gray-700 dark:text-gray-300">{t('dropHere')}</p>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          data-testid="attach-file-input"
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        <button type="button" className={buttonClass.secondary} onClick={() => inputRef.current?.click()} disabled={busy}>
          {t('chooseFiles')}
        </button>
      </div>
      <p className="text-xs text-gray-600 dark:text-gray-400">{t('computerExplain')}</p>

      {items.length > 0 && (
        <ul className="divide-y divide-gray-200 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg">
          {items.map((it) => (
            <li key={it.key} className="flex items-start gap-3 px-3 py-2">
              <FileIcon name={it.file.name} className="text-xl mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-gray-800 dark:text-gray-100 break-all">{it.file.name}</p>
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  {formatBytes(it.file.size)}
                  {it.status === 'uploading' && ` ・ ${t('uploading')}`}
                  {it.status === 'done' && ` ・ ${t('attached')}`}
                </p>
                {it.status === 'error' && !isAuthError(it.error) && (
                  <div className="mt-0.5 text-xs">
                    <AttachProblem error={it.error} />
                  </div>
                )}
              </div>
              {it.status === 'uploading' ? (
                <FaSpinner className="animate-spin text-blue-600 mt-1" aria-label={t('saving')} />
              ) : it.status === 'done' ? (
                <FaCheck className="text-green-600 mt-1" aria-label={t('done')} />
              ) : (
                <button
                  type="button"
                  className="inline-flex items-center justify-center min-h-11 min-w-11 -my-2 text-gray-500 hover:text-gray-700 dark:hover:text-gray-200 disabled:opacity-40"
                  onClick={() => setItems((prev) => prev.filter((x) => x.key !== it.key))}
                  disabled={busy}
                  aria-label={t('removeFromSelection', { name: it.file.name })}
                >
                  <FaTimes aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {problem !== null && <AttachProblem error={problem} />}

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={buttonClass.secondary} onClick={onClose} disabled={busy}>
          {tc('close')}
        </button>
        <button type="button" className={buttonClass.primary} onClick={run} disabled={busy || pending === 0}>
          {busy ? <FaSpinner className="animate-spin" aria-hidden /> : <FaCloudUploadAlt aria-hidden />}
          {pending > 0 ? t('attachN', { count: pending }) : t('attachButton')}
        </button>
      </div>
    </div>
  );
}

type Crumb = { id: string | null; name: string };

function RdmTab({ projectId, resourceId, attachedFileIds, busy, setBusy, onClose, onChanged }: TabProps & { attachedFileIds: Set<string> }) {
  const t = useTranslations('DetailAttach');
  const tc = useTranslations('DetailCommon');
  const storageName = useCallback(
    (s: OSFStorage) => (s.attributes.provider === 'osfstorage' ? t('projectStorage') : (s.attributes.name ?? s.attributes.provider)),
    [t]
  );
  const [storages, setStorages] = useState<OSFStorage[] | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const [path, setPath] = useState<Crumb[]>([]);
  const [entries, setEntries] = useState<{ key: string; files: OSFFile[] } | null>(null);
  const [selected, setSelected] = useState<Map<string, OSFFile>>(new Map());
  const [problem, setProblem] = useState<unknown>(null);

  useEffect(() => {
    let alive = true;
    listStorages(projectId)
      .then((list) => {
        if (!alive) return;
        setStorages(list);
        if (list.length === 1) {
          setProvider(list[0].attributes.provider);
          setPath([{ id: null, name: storageName(list[0]) }]);
        }
      })
      .catch((err) => alive && setProblem(err));
    return () => {
      alive = false;
    };
  }, [projectId, storageName]);

  const folderId = path.length ? path[path.length - 1].id : null;
  const listKey = `${provider}|${folderId ?? ''}`;
  useEffect(() => {
    if (!provider) return;
    let alive = true;
    listFolder(projectId, provider, folderId)
      .then((files) => alive && setEntries({ key: listKey, files }))
      .catch((err) => alive && setProblem(err));
    return () => {
      alive = false;
    };
  }, [projectId, provider, folderId, listKey]);

  const toggle = (f: OSFFile) =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(f.id)) next.delete(f.id);
      else next.set(f.id, f);
      return next;
    });

  const run = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const uris: string[] = [];
      for (const f of selected.values()) uris.push((await registerFile(projectId, f.id)).uri);
      await updateMediaLinks(projectId, resourceId, { add: uris });
      onChanged();
      setBusy(false);
      onClose();
    } catch (err) {
      setProblem(err);
      setBusy(false);
    }
  };

  const files = entries?.key === listKey ? entries.files : null;

  return (
    <div className="space-y-4">
      {!provider ? (
        storages === null ? (
          problem === null && <Spinner text={t('loadingStorages')} />
        ) : (
          <ul className="space-y-2">
            {storages.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="w-full flex items-center gap-3 min-h-11 px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 text-left"
                  onClick={() => {
                    setProvider(s.attributes.provider);
                    setPath([{ id: null, name: storageName(s) }]);
                  }}
                >
                  <FaHdd className="text-blue-600 dark:text-blue-400" aria-hidden />
                  <span className="text-sm text-gray-800 dark:text-gray-100">{storageName(s)}</span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : (
        <>
          <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label={t('folderPath')}>
            {storages && storages.length > 1 && (
              <>
                <button type="button" className="min-h-11 text-blue-700 dark:text-blue-300 hover:underline" onClick={() => { setProvider(null); setPath([]); }}>
                  {t('storageList')}
                </button>
                <FaChevronRight className="text-gray-400 text-xs" aria-hidden />
              </>
            )}
            {path.map((c, i) => (
              <span key={`${c.id}-${i}`} className="inline-flex items-center gap-1">
                {i > 0 && <FaChevronRight className="text-gray-400 text-xs" aria-hidden />}
                {i === path.length - 1 ? (
                  <span className="font-medium text-gray-800 dark:text-gray-100 break-all">{c.name}</span>
                ) : (
                  <button type="button" className="min-h-11 text-blue-700 dark:text-blue-300 hover:underline break-all" onClick={() => setPath(path.slice(0, i + 1))}>
                    {c.name}
                  </button>
                )}
              </span>
            ))}
          </nav>
          {files === null ? (
            problem === null && <Spinner text={t('loadingFiles')} />
          ) : files.length === 0 ? (
            <p className="text-sm text-gray-600 dark:text-gray-400 py-4 text-center">{t('emptyFolder')}</p>
          ) : (
            <ul className="divide-y divide-gray-200 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg">
              {files.map((f) =>
                f.attributes.kind === 'folder' ? (
                  <li key={f.id}>
                    <button
                      type="button"
                      className="w-full flex items-center gap-3 min-h-11 px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-left"
                      onClick={() => setPath([...path, { id: f.id, name: f.attributes.name }])}
                    >
                      <FaFolder className="text-xl text-yellow-500" aria-hidden />
                      <span className="text-sm text-gray-800 dark:text-gray-100 break-all flex-1">{f.attributes.name}</span>
                      <FaChevronRight className="text-gray-400 text-xs" aria-hidden />
                    </button>
                  </li>
                ) : (
                  <li key={f.id}>
                    <label className={`flex items-center gap-3 min-h-11 px-3 py-2 ${attachedFileIds.has(f.id) ? 'opacity-60' : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700'}`}>
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0"
                        checked={attachedFileIds.has(f.id) || selected.has(f.id)}
                        disabled={attachedFileIds.has(f.id) || busy}
                        onChange={() => toggle(f)}
                      />
                      <FileThumb projectId={projectId} file={{ fileId: f.id, name: f.attributes.name }} size="sm" iconClassName="text-xl" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-gray-800 dark:text-gray-100 break-all">{f.attributes.name}</span>
                        <span className="block text-xs text-gray-600 dark:text-gray-400">
                          {formatBytes(f.attributes.size)}
                          {attachedFileIds.has(f.id) && ` ・ ${t('alreadyAttached')}`}
                        </span>
                      </span>
                    </label>
                  </li>
                )
              )}
            </ul>
          )}
        </>
      )}

      {problem !== null && <AttachProblem error={problem} />}

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={buttonClass.secondary} onClick={onClose} disabled={busy}>
          {tc('close')}
        </button>
        <button type="button" className={buttonClass.primary} onClick={run} disabled={busy || selected.size === 0}>
          {busy ? <FaSpinner className="animate-spin" aria-hidden /> : <FaCheck aria-hidden />}
          {selected.size > 0 ? t('attachSelectedN', { count: selected.size }) : t('attachButton')}
        </button>
      </div>
    </div>
  );
}

function Spinner({ text }: { text: string }) {
  return (
    <p className="flex items-center justify-center gap-2 py-6 text-sm text-gray-500 dark:text-gray-400">
      <FaSpinner className="animate-spin" aria-hidden /> {text}
    </p>
  );
}
