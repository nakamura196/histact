'use client';

/**
 * Image previews of attached files. The bytes come from
 * /api/projects/:id/files/:fileId/content, which needs the signed-in user's
 * GakuNin RDM token — so anonymous visitors (public projects) get the icon
 * and a sign-in hint, and any failure (expired login, no permission, deleted
 * file, timeout — the API answers 504 after 15 s) quietly falls back to the icon.
 */
import { useEffect, useRef, useState } from 'react';
import { useSession } from '@/lib/session-client';
import { useTranslations } from 'use-intl';
import { FaExternalLinkAlt, FaSpinner, FaTimes } from 'react-icons/fa';
import { fileContentUrl, isPreviewableImage } from '@/lib/attachments/model';
import { buttonClass } from '../ui';
import { FileIcon } from './FileIcon';

export type PreviewFile = { fileId: string | null; name: string; encodingFormat?: string | null; contentUrl?: string | null };

/**
 * 'show': fetch previews; 'signIn': would have a preview after signing in;
 * 'none': not an image (or session still loading).
 */
export function usePreviewState(file: PreviewFile): 'show' | 'signIn' | 'none' {
  const { status } = useSession();
  if (!file.fileId || !isPreviewableImage(file.encodingFormat, file.name)) return 'none';
  if (status === 'authenticated') return 'show';
  return status === 'unauthenticated' ? 'signIn' : 'none';
}

const SIZES = {
  // iconBox keeps names aligned in lists whether a row shows a thumbnail or an icon.
  sm: { box: 'h-10 w-10', iconBox: 'w-10', icon: 'text-xl' },
  md: { box: 'h-16 w-16', iconBox: 'w-16', icon: 'text-3xl' },
  lg: { box: 'h-32 w-32 sm:h-40 sm:w-40', iconBox: '', icon: 'text-5xl' },
} as const;

/**
 * Thumbnail, or the file-type icon. With `onOpen` the thumbnail is a button
 * that opens the enlarged view.
 */
export function FileThumb({
  projectId,
  file,
  size = 'md',
  onOpen,
  iconClassName,
}: {
  projectId: string;
  file: PreviewFile;
  size?: keyof typeof SIZES;
  onOpen?: () => void;
  /** Classes for the icon fallback (defaults per size). */
  iconClassName?: string;
}) {
  const t = useTranslations('DetailAttach');
  const state = usePreviewState(file);
  const src = state === 'show' && file.fileId ? fileContentUrl(projectId, file.fileId, 'thumb') : null;
  const [result, setResult] = useState<{ src: string; ok: boolean } | null>(null);
  // Failures (401/403/404/415/504 …) all surface as onError; the server times out after 15 s.
  const done = (ok: boolean) => src && setResult((prev) => (prev?.src === src ? prev : { src, ok }));

  const { box, iconBox, icon } = SIZES[size];
  const current = result?.src === src ? result : null;
  if (!src || current?.ok === false) {
    return (
      <span className={`inline-flex shrink-0 justify-center ${iconBox}`} data-testid="file-thumb-icon">
        <FileIcon mime={file.encodingFormat} name={file.name} className={iconClassName ?? icon} />
      </span>
    );
  }

  const img = (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      onLoad={() => done(true)}
      onError={() => done(false)}
      className={`h-full w-full object-cover transition-opacity ${current?.ok ? 'opacity-100' : 'opacity-0'}`}
    />
  );
  const frame = `relative ${box} shrink-0 overflow-hidden rounded-md border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-700`;
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      className={`${frame} cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 hover:ring-2 hover:ring-blue-300`}
      aria-label={t('previewOpen', { name: file.name })}
      data-testid="file-thumb"
    >
      {img}
    </button>
  ) : (
    <span className={frame} data-testid="file-thumb">
      {img}
    </span>
  );
}

/** Enlarged image in a dialog, with 「RDM で開く」. */
export function ImagePreviewDialog({ projectId, file, onClose }: { projectId: string; file: PreviewFile & { fileId: string }; onClose: () => void }) {
  const t = useTranslations('DetailAttach');
  const tc = useTranslations('DetailCommon');
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading');
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Focus the close button while open, Escape closes, focus returns to the thumbnail afterwards.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-preview-title"
        className="flex max-h-[95vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-white shadow-xl dark:bg-gray-800"
        onClick={(e) => e.stopPropagation()}
        data-testid="image-preview-dialog"
      >
        <div className="flex items-center justify-between gap-2 border-b border-gray-200 px-4 py-2 dark:border-gray-700">
          <h2 id="image-preview-title" className="min-w-0 break-all text-base font-semibold text-gray-800 dark:text-gray-100">
            {file.name}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center text-gray-500 hover:text-gray-800 dark:hover:text-gray-200"
            aria-label={tc('close')}
          >
            <FaTimes aria-hidden />
          </button>
        </div>
        <div className="relative flex min-h-48 flex-1 items-center justify-center overflow-auto bg-gray-900/5 p-2 dark:bg-black/30">
          {state === 'loading' && (
            <p className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-gray-600 dark:text-gray-300" role="status">
              <FaSpinner className="animate-spin" aria-hidden /> {t('previewLoading')}
            </p>
          )}
          {state === 'failed' ? (
            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <FileIcon mime={file.encodingFormat} name={file.name} className="text-6xl" />
              <p className="text-sm text-gray-700 dark:text-gray-200">{t('previewFailed')}</p>
            </div>
          ) : (
            <img
              src={fileContentUrl(projectId, file.fileId, 'full')}
              alt={file.name}
              onLoad={() => setState('ok')}
              onError={() => setState('failed')}
              className={`max-h-[80vh] max-w-full object-contain ${state === 'ok' ? '' : 'invisible'}`}
            />
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-gray-200 px-4 py-3 dark:border-gray-700">
          {file.contentUrl && (
            <a href={file.contentUrl} target="_blank" rel="noopener noreferrer" className={buttonClass.primary}>
              <FaExternalLinkAlt aria-hidden /> {t('openInRdm')}
            </a>
          )}
          <button type="button" className={buttonClass.secondary} onClick={onClose}>
            {tc('close')}
          </button>
        </div>
      </div>
    </div>
  );
}
