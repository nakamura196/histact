'use client';

import { FaFile, FaFileAlt, FaFileAudio, FaFileImage, FaFilePdf, FaFileVideo } from 'react-icons/fa';
import { fileCategory, mimeFromName } from '@/lib/attachments/model';

const ICONS = {
  image: { Icon: FaFileImage, cls: 'text-emerald-600 dark:text-emerald-400', label: 'kindImage' },
  pdf: { Icon: FaFilePdf, cls: 'text-red-600 dark:text-red-400', label: 'kindPdf' },
  text: { Icon: FaFileAlt, cls: 'text-blue-600 dark:text-blue-400', label: 'kindText' },
  audio: { Icon: FaFileAudio, cls: 'text-purple-600 dark:text-purple-400', label: 'kindAudio' },
  video: { Icon: FaFileVideo, cls: 'text-purple-600 dark:text-purple-400', label: 'kindVideo' },
  other: { Icon: FaFile, cls: 'text-gray-500 dark:text-gray-400', label: 'kindOther' },
} as const;

function info(mime: string | null | undefined, name?: string) {
  return ICONS[fileCategory(mime ?? (name ? mimeFromName(name) : null))];
}

export function FileIcon({ mime, name, className = 'text-2xl' }: { mime?: string | null; name?: string; className?: string }) {
  const { Icon, cls } = info(mime, name);
  return <Icon aria-hidden className={`${cls} shrink-0 ${className}`} />;
}

/** Message key (DetailAttach) of the plain word for the kind of file (画像, PDF, テキスト, …). */
export function fileKindKey(mime?: string | null, name?: string) {
  return info(mime, name).label;
}
