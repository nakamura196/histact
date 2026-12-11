'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { FaExternalLinkAlt, FaLink, FaTimes } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import { resourceHref } from '@/lib/store/links';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { classLabel, kindLabel } from '@/lib/ui/glossary';
import type { ResourceIndex } from './lib/api';
import type { ApiResource } from './lib/types';
import { isIri, looksLikeIri, type FieldDef } from './lib/fields';
import { isEditableKind, resourceLabel } from './lib/labels';
import QuickCreateDialog from './forms/QuickCreateDialog';
import { useClassTree, useFormLocale } from './forms/hooks';
import { linkTargets, matchesTargets } from './forms/linkTargets';
import { inputClass } from './ui';

type Props = {
  projectId: string;
  field: Pick<FieldDef, 'path' | 'label' | 'class' | 'strictIri'>;
  value: string;
  onChange: (value: string) => void;
  index: ResourceIndex;
  /** A record was registered from the 「新しく登録」 dialog. */
  onCreated?: (resource: ApiResource) => void;
  /** Removing the chip removes the whole row (multi-valued fields) instead of just clearing it. */
  onRemove?: () => void;
  invalid?: boolean;
  describedBy?: string;
  id?: string;
};

const MAX_SUGGESTIONS = 20;

type Option =
  | { key: string; type: 'resource'; resource: ApiResource }
  | { key: string; type: 'create'; name: string }
  | { key: string; type: 'iri'; iri: string }
  | { key: string; type: 'toggle'; count: number };

/**
 * Link field (場所・所蔵機関, 関わった人, 使った史料 …): search records by name,
 * show the chosen one as a chip, or register a new one on the spot.
 * Identifiers (IRIs) are shown and typed only in 詳しい表示.
 */
export default function IriPicker({ projectId, field, value, onChange, index, onCreated, onRemove, invalid, describedBy, id }: Props) {
  const t = useTranslations('FormsLink');
  const locale = useFormLocale();
  const { advanced } = useAdvancedMode();
  const tree = useClassTree(projectId);
  const targets = linkTargets(field, tree);
  const [open, setOpen] = useState(false);
  /** Highlighted suggestion; -1 = none (the list opens with nothing chosen, N-11). */
  const [active, setActive] = useState(-1);
  const [showAll, setShowAll] = useState(false);
  const [dialog, setDialog] = useState<string | null>(null);
  /** An identifier being typed stays in the text box until it is chosen or the box is left. */
  const [typing, setTyping] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const focusChip = useRef(false);
  const baseId = useId();
  const listId = `${baseId}-list`;

  const trimmed = value.trim();
  const linked = index.byUri.get(trimmed);
  const chip = !!trimmed && (!!linked || (looksLikeIri(trimmed) && !typing));

  useEffect(() => {
    if (chip && focusChip.current) {
      focusChip.current = false;
      chipRef.current?.focus();
    }
  }, [chip]);

  const { options, hiddenCount } = (() => {
    const q = trimmed.toLowerCase();
    const candidates = index.all.filter((r) => isEditableKind(r.kind));
    const matchesQuery = (r: ApiResource) =>
      !q || resourceLabel(r).toLowerCase().includes(q) || (advanced && r.uri.toLowerCase().includes(q));
    const fitting = candidates.filter((r) => matchesTargets(r, targets));
    const pool = showAll ? candidates : fitting;
    const found = pool.filter(matchesQuery);
    const hidden = showAll ? 0 : candidates.filter((r) => !matchesTargets(r, targets) && matchesQuery(r)).length;
    const list: Option[] = found.slice(0, MAX_SUGGESTIONS).map((r) => ({ key: r.id, type: 'resource', resource: r }));
    if (trimmed && targets.create.length && !found.some((r) => resourceLabel(r) === trimmed) && !looksLikeIri(trimmed)) {
      list.push({ key: '__create', type: 'create', name: trimmed });
    }
    if (advanced && isIri(trimmed) && !index.byUri.has(trimmed)) list.push({ key: '__iri', type: 'iri', iri: trimmed });
    if (hidden > 0 || showAll) list.push({ key: '__toggle', type: 'toggle', count: hidden });
    return { options: list, hiddenCount: hidden };
  })();

  const activeIndex = active < 0 || options.length === 0 ? -1 : Math.min(active, options.length - 1);
  /** ↓ from nothing goes to the first real record, not to 「新しく登録」. */
  const firstIndex = Math.max(0, options.findIndex((o) => o.type === 'resource'));
  const optionId = (i: number) => `${baseId}-opt-${i}`;

  const choose = (opt: Option) => {
    if (opt.type === 'resource') {
      focusChip.current = true;
      onChange(opt.resource.uri);
      setOpen(false);
    } else if (opt.type === 'iri') {
      focusChip.current = true;
      setTyping(false);
      onChange(opt.iri);
      setOpen(false);
    } else if (opt.type === 'create') {
      setOpen(false);
      setDialog(opt.name);
    } else {
      setShowAll((v) => !v);
      setActive(-1);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      if (options.length) setActive(activeIndex < 0 ? firstIndex : (activeIndex + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      if (options.length) setActive(activeIndex < 0 ? options.length - 1 : (activeIndex - 1 + options.length) % options.length);
    } else if (e.key === 'Enter') {
      if (open) {
        // Enter never submits the record form from here; it only confirms a highlighted suggestion.
        e.preventDefault();
        if (activeIndex >= 0 && options[activeIndex]) choose(options[activeIndex]);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
      }
    }
  };

  const clear = () => {
    if (onRemove) {
      onRemove();
      return;
    }
    onChange('');
    setShowAll(false);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const dialogNode = dialog !== null && (
    <QuickCreateDialog
      projectId={projectId}
      fieldLabel={field.label}
      initialName={dialog}
      options={targets.create}
      onClose={() => {
        setDialog(null);
        setTimeout(() => inputRef.current?.focus(), 0);
      }}
      onCreated={(resource) => {
        onCreated?.(resource);
        focusChip.current = true;
        onChange(resource.uri);
        setDialog(null);
      }}
    />
  );

  if (chip) {
    const name = linked ? resourceLabel(linked) : advanced ? trimmed : t('external');
    const href = linked ? resourceHref(projectId, linked) : null;
    return (
      <div>
        <div
          className={`flex items-center gap-2 rounded-lg border px-2 py-1 bg-blue-50 dark:bg-blue-900/20 ${invalid ? 'border-red-600 border-2' : 'border-blue-200 dark:border-blue-800'}`}
        >
          {linked ? <FaLink aria-hidden className="shrink-0 text-blue-700 dark:text-blue-300" /> : <FaExternalLinkAlt aria-hidden className="shrink-0 text-gray-600" />}
          <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-2">
            <span className="text-base text-gray-900 dark:text-gray-100 break-all">{name}</span>
            {linked && (
              <span className="text-xs text-gray-600 dark:text-gray-400">
                {linked.types[0] ? classLabel(linked.types[0], locale) : kindLabel(linked.kind, locale, true)}
              </span>
            )}
            {href && (
              <Link href={href} target="_blank" className="inline-flex items-center min-h-11 px-1 text-sm text-blue-700 dark:text-blue-400 hover:underline">
                {t('open')}
              </Link>
            )}
          </div>
          <button
            ref={chipRef}
            id={id}
            type="button"
            className="shrink-0 inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-blue-100 dark:hover:bg-gray-700"
            aria-label={t('remove', { name })}
            aria-describedby={describedBy}
            title={t('remove', { name })}
            onClick={clear}
          >
            <FaTimes aria-hidden />
          </button>
        </div>
        {advanced && <code className="mt-1 block text-xs text-gray-600 dark:text-gray-400 break-all">{trimmed}</code>}
        {dialogNode}
      </div>
    );
  }

  return (
    <div className="relative flex-1 min-w-0">
      <input
        ref={inputRef}
        id={id}
        type="text"
        value={value}
        placeholder={field.strictIri ? t('placeholder') : t('placeholderLoose')}
        className={`${inputClass} min-h-11 ${invalid ? 'border-red-600 dark:border-red-500 border-2' : ''}`}
        onChange={(e) => {
          onChange(e.target.value);
          setTyping(true);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => {
          setActive(-1);
          setOpen(true);
        }}
        onBlur={() =>
          setTimeout(() => {
            setOpen(false);
            setTyping(false);
          }, 150)
        }
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
      />

      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('listLabel', { label: field.label })}
          className="absolute z-30 mt-1 w-full max-h-80 overflow-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg"
        >
          {index.loading && <li className="px-3 py-2 text-sm text-gray-600">{t('loading')}</li>}
          {!index.loading && !options.some((o) => o.type === 'resource') && (
            <li className="px-3 py-2 text-sm text-gray-600 dark:text-gray-400">{t('none')}</li>
          )}
          {options.map((opt, i) => {
            const isActive = i === activeIndex;
            const cls = `block w-full text-left px-3 py-2 min-h-11 cursor-pointer ${isActive ? 'bg-blue-100 dark:bg-gray-700' : 'hover:bg-blue-50 dark:hover:bg-gray-700'}`;
            return (
              <li
                key={opt.key}
                id={optionId(i)}
                role="option"
                aria-selected={isActive}
                className={cls}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(opt)}
              >
                {opt.type === 'resource' && (
                  <>
                    <div className="text-base text-gray-900 dark:text-gray-100">{resourceLabel(opt.resource)}</div>
                    <div className="text-xs text-gray-600 dark:text-gray-400 truncate">
                      {opt.resource.types[0] ? classLabel(opt.resource.types[0], locale) : kindLabel(opt.resource.kind, locale, true)}
                      {advanced && ` · ${opt.resource.uri}`}
                    </div>
                  </>
                )}
                {opt.type === 'create' && <span className="text-base font-medium text-blue-700 dark:text-blue-300">{t('createNew', { name: opt.name })}</span>}
                {opt.type === 'iri' && <span className="text-sm text-gray-800 dark:text-gray-200 break-all">{t('useIri', { iri: opt.iri })}</span>}
                {opt.type === 'toggle' && (
                  <span className="text-sm text-gray-700 dark:text-gray-300">{showAll ? t('showFiltered') : t('showAll', { count: hiddenCount })}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {trimmed && !field.strictIri && <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{t('looseText')}</p>}
      {dialogNode}
    </div>
  );
}
