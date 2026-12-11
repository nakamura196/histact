'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { FaKey, FaPlus, FaTrash, FaCopy, FaCheck, FaPen } from 'react-icons/fa';
import type { ApiKeyRecord } from '@/lib/api-keys/types';
import { formatTimestamp } from '@/lib/dates/timestamp';

type CreatedKey = ApiKeyRecord & { plaintext: string };

/** Subset of GET /api/me used here. */
type MeProject = {
  id: string;
  title: string | null;
  permissions: string[];
  verifiedAt: string;
  apiKeyCanWrite: boolean;
  apiKeyWriteExpiresAt: string | null;
};

// Strings not (yet) in src/messages/*.json — kept local so this component
// doesn't depend on message-file edits.
const EXTRA = {
  ja: {
    neverUsed: '未使用',
    rename: 'ラベルを変更',
    save: '保存',
    cancel: 'キャンセル',
    writableTitle: 'API キーで書き込めるプロジェクト',
    writableHelp:
      'API キーには GakuNin RDM の権限が含まれないため、ブラウザで最後にプロジェクトを開いたときに確認した権限を使います（有効期限 7 日）。期限が切れたら、ブラウザでプロジェクト一覧か該当プロジェクトを開き直してください。',
    writableUntil: '書き込み可（期限',
    expired: '確認期限切れ',
    readOnly: '閲覧のみ',
    noProjects: 'まだ権限が確認されたプロジェクトはありません。プロジェクト一覧を開くと確認されます。',
    allKeys: 'このユーザーのすべての API キーに共通です。',
  },
  en: {
    neverUsed: 'Never used',
    rename: 'Rename',
    save: 'Save',
    cancel: 'Cancel',
    writableTitle: 'Projects your API keys can write to',
    writableHelp:
      'API keys carry no GakuNin RDM permissions, so HistAct uses the permissions verified the last time you opened the project in a browser (valid for 7 days). When they expire, open the project list or the project in a browser again.',
    writableUntil: 'Writable (until',
    expired: 'Verification expired',
    readOnly: 'Read only',
    noProjects: 'No project permissions verified yet. Open the project list to verify them.',
    allKeys: 'Applies to all API keys of this user.',
  },
} as const;

export function ApiKeyManager() {
  const t = useTranslations('ProfilePage.apiKeys');
  const locale = useLocale();
  const x = locale.startsWith('ja') ? EXTRA.ja : EXTRA.en;
  const [meProjects, setMeProjects] = useState<MeProject[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [createdKey, setCreatedKey] = useState<CreatedKey | null>(null);
  const [copied, setCopied] = useState(false);

  async function reload() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/api-keys');
      if (!res.ok) throw new Error(await res.text());
      const json = await res.json();
      setKeys(json.data ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }

  async function loadMe() {
    try {
      const res = await fetch('/api/me');
      if (!res.ok) return;
      const json = await res.json();
      setMeProjects(json.projects ?? []);
    } catch {
      // non-fatal: the key list still works
    }
  }

  useEffect(() => {
    reload();
    loadMe();
  }, []);

  async function handleRename(id: string) {
    setError(null);
    try {
      const res = await fetch(`/api/api-keys/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: editLabel || null }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? res.statusText);
      setEditingId(null);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to rename');
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: newLabel || null }),
      });
      if (!res.ok) throw new Error(await res.text());
      const json = await res.json();
      setCreatedKey(json.data);
      setNewLabel('');
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create');
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm(t('confirmRevoke'))) return;
    try {
      const res = await fetch(`/api/api-keys/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await res.text());
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to revoke');
    }
  }

  async function copyToClipboard(text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="pt-6 border-t border-gray-200 dark:border-gray-700">
      <div className="flex items-center mb-4">
        <FaKey className="text-gray-400 dark:text-gray-500 text-xl mr-3" />
        <h3 className="text-xl font-semibold">{t('title')}</h3>
      </div>
      <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">{t('description')}</p>

      {createdKey && (
        <div className="mb-4 p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg">
          <p className="text-sm font-medium text-green-800 dark:text-green-200 mb-2">
            {t('createdNotice')}
          </p>
          <div className="flex items-center bg-white dark:bg-gray-900 rounded p-2 font-mono text-xs break-all">
            <code className="flex-1">{createdKey.plaintext}</code>
            <button
              onClick={() => copyToClipboard(createdKey.plaintext)}
              className="ml-2 p-2 text-gray-500 hover:text-gray-900 dark:hover:text-gray-100"
              type="button"
              aria-label={t('copy')}
            >
              {copied ? <FaCheck /> : <FaCopy />}
            </button>
          </div>
          <button
            onClick={() => setCreatedKey(null)}
            className="mt-2 text-sm text-green-700 dark:text-green-300 underline"
            type="button"
          >
            {t('dismiss')}
          </button>
        </div>
      )}

      <form onSubmit={handleCreate} className="flex gap-2 mb-4">
        <input
          type="text"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder={t('labelPlaceholder')}
          maxLength={100}
          className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-sm"
        />
        <button
          type="submit"
          disabled={creating}
          className="inline-flex items-center px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-sm disabled:opacity-50"
        >
          <FaPlus className="mr-2" />
          {creating ? t('creating') : t('create')}
        </button>
      </form>

      {error && (
        <div className="mb-4 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">{t('loading')}</p>
      ) : keys.length === 0 ? (
        <p className="text-sm text-gray-500">{t('empty')}</p>
      ) : (
        <ul className="divide-y divide-gray-200 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-md">
          {keys.map((key) => (
            <li key={key.id} className="flex items-start justify-between p-3">
              <div className="flex-1 min-w-0">
                {editingId === key.id ? (
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleRename(key.id);
                    }}
                  >
                    <input
                      type="text"
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      maxLength={100}
                      autoFocus
                      className="flex-1 min-w-0 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-sm"
                    />
                    <button type="submit" className="px-2 py-1 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded">
                      {x.save}
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className="px-2 py-1 text-sm text-gray-600 dark:text-gray-300">
                      {x.cancel}
                    </button>
                  </form>
                ) : (
                  <p className="font-medium text-sm flex items-center gap-2">
                    {key.label || <span className="text-gray-400">{t('unnamed')}</span>}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(key.id);
                        setEditLabel(key.label ?? '');
                      }}
                      className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                      aria-label={x.rename}
                      title={x.rename}
                    >
                      <FaPen className="text-xs" />
                    </button>
                  </p>
                )}
                <p className="text-xs text-gray-500 dark:text-gray-400 font-mono mt-1">
                  {key.prefix}…
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  {t('createdAt')}: {formatTimestamp(key.createdAt, locale)}
                  {' · '}
                  {t('lastUsedAt')}: {key.lastUsedAt ? formatTimestamp(key.lastUsedAt, locale) : x.neverUsed}
                </p>
              </div>
              <button
                onClick={() => handleDelete(key.id)}
                className="ml-3 p-2 text-red-600 hover:text-red-800 dark:text-red-400"
                type="button"
                aria-label={t('revoke')}
              >
                <FaTrash />
              </button>
            </li>
          ))}
        </ul>
      )}

      {meProjects && (
        <div className="mt-6">
          <h4 className="font-semibold text-sm mb-1">{x.writableTitle}</h4>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
            {x.writableHelp} {x.allKeys}
          </p>
          {meProjects.length === 0 ? (
            <p className="text-sm text-gray-500">{x.noProjects}</p>
          ) : (
            <ul className="divide-y divide-gray-200 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-md text-sm">
              {meProjects.map((p) => {
                const hasWrite = p.permissions.includes('write');
                return (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <span className="min-w-0 break-words">
                      {p.title ?? p.id} <span className="text-xs text-gray-400 font-mono">({p.id})</span>
                    </span>
                    {p.apiKeyCanWrite ? (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300">
                        {x.writableUntil} {formatTimestamp(p.apiKeyWriteExpiresAt, locale, { dateOnly: true })})
                      </span>
                    ) : hasWrite ? (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-200">
                        {x.expired}
                      </span>
                    ) : (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                        {x.readOnly}
                      </span>
                    )}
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
