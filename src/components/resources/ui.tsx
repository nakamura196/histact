'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { FaArrowLeft, FaChartLine, FaCube, FaSpinner, FaUser } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import type { EditableKind } from './lib/types';

export const inputClass =
  'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100';

export const buttonClass = {
  primary:
    'inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 bg-blue-600 dark:bg-blue-500 text-white rounded-lg hover:bg-blue-700 dark:hover:bg-blue-600 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors',
  secondary:
    'inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 transition-colors',
  danger:
    'inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 bg-red-600 dark:bg-red-500 text-white rounded-lg hover:bg-red-700 dark:hover:bg-red-600 disabled:bg-gray-400 transition-colors',
  small:
    'inline-flex items-center gap-1 px-2 py-1 text-xs border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50',
  /** Low-emphasis action that is still a 44px touch target (U-33). */
  compact:
    'inline-flex items-center justify-center gap-1.5 min-h-11 min-w-11 px-3 text-sm border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 transition-colors',
};

export function KindIcon({ kind, className }: { kind: EditableKind; className?: string }) {
  const Icon = kind === 'activity' ? FaChartLine : kind === 'agent' ? FaUser : FaCube;
  return <Icon className={className ?? 'text-blue-600 dark:text-blue-400'} />;
}

export function Loading({ text }: { text?: string }) {
  const t = useTranslations('DetailCommon');
  return (
    <div className="flex items-center justify-center py-12" role="status">
      <FaSpinner className="animate-spin text-3xl text-blue-600 dark:text-blue-400 mr-3" />
      <span className="text-gray-600 dark:text-gray-400">{text ?? t('loading')}</span>
    </div>
  );
}

export function ErrorBox({ title, message, children }: { title?: string; message?: string | null; children?: ReactNode }) {
  const t = useTranslations('DetailCommon');
  return (
    <div role="alert" className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
      <p className="text-red-800 dark:text-red-200 font-medium">{title ?? t('errorTitle')}</p>
      {message && <p className="text-red-600 dark:text-red-300 text-sm mt-1 whitespace-pre-wrap">{message}</p>}
      {children}
    </div>
  );
}

export function NoticeBox({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'ok' }) {
  const cls = {
    info: 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200',
    warn: 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800 text-yellow-800 dark:text-yellow-200',
    ok: 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-green-800 dark:text-green-200',
  }[tone];
  return <div className={`border rounded-lg p-4 text-sm ${cls}`}>{children}</div>;
}

export function BackLink({ href, children, onClick }: { href: string; children: ReactNode; onClick?: (e: React.MouseEvent) => void }) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className="inline-flex items-center min-h-11 space-x-2 text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
    >
      <FaArrowLeft />
      <span>{children}</span>
    </Link>
  );
}

export function Page({ back, children }: { back?: ReactNode; children: ReactNode }) {
  return (
    <div className="container mx-auto px-4 py-8">
      {back && <div className="mb-6">{back}</div>}
      {children}
    </div>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg dark:shadow-gray-900 p-6 md:p-8">{children}</div>;
}

export function TypeBadge({ children }: { children: ReactNode }) {
  return (
    <span className="px-2 py-0.5 text-xs bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 rounded">
      {children}
    </span>
  );
}
