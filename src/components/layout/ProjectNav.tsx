'use client';

import { useEffect, useMemo, useRef, useState, type ComponentType, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { Link, usePathname, useRouter } from '@/i18n/routing';
import {
  FaBars,
  FaBook,
  FaChevronDown,
  FaClock,
  FaFileAlt,
  FaFileExcel,
  FaFileExport,
  FaFileImport,
  FaFolder,
  FaHdd,
  FaHome,
  FaListUl,
  FaProjectDiagram,
  FaSearch,
  FaSitemap,
  FaTimes,
  FaTrashAlt,
  FaUsers,
  FaArchive,
} from 'react-icons/fa';
import { KIND_TERMS, UI_TERMS, asLocale, type Locale } from '@/lib/ui/glossary';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { SiteSettings } from '@/components/layout/SiteSettings';

type NavItem = {
  key: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  /** Visible name. Concept names come from the glossary so every screen uses the same word. */
  label: (locale: Locale, t: (key: string) => string) => string;
  /** Other path prefixes that belong to this item (e.g. the three "種類別の一覧" tabs). */
  also?: string[];
};
type NavGroup = { key: 'record' | 'browse' | 'data' | 'developer'; items: NavItem[] };

/**
 * Researcher items first; developer tools (API) in their own group at the end.
 * Source: docs/usability/2026-09-evaluation.md U-26.
 */
export function projectNavGroups(projectId: string): NavGroup[] {
  const p = `/projects/${projectId}`;
  return [
    {
      key: 'record',
      items: [
        { key: 'activities', href: `${p}/activities`, icon: FaListUl, label: (l) => KIND_TERMS.activity[l] },
        { key: 'entities', href: `${p}/entities`, icon: FaArchive, label: (l) => KIND_TERMS.entity[l] },
        { key: 'agents', href: `${p}/agents`, icon: FaUsers, label: (l) => KIND_TERMS.agent[l] },
        // GakuNin RDM files are research material, not a developer tool (manual feedback, 2026-09).
        { key: 'storage', href: `${p}/storage`, icon: FaHdd, label: (l) => UI_TERMS.rdmFiles[l], also: [`${p}/files`] },
        { key: 'trash', href: `${p}/trash`, icon: FaTrashAlt, label: (l) => UI_TERMS.trash[l] },
      ],
    },
    {
      key: 'browse',
      items: [
        {
          key: 'byKind',
          href: `${p}/activity-hierarchy`,
          icon: FaSitemap,
          label: (l) => UI_TERMS.browseByKind[l],
          also: [`${p}/entity-hierarchy`, `${p}/agent-hierarchy`],
        },
        { key: 'structure', href: `${p}/structure`, icon: FaProjectDiagram, label: (l) => UI_TERMS.structure[l] },
        { key: 'timeline', href: `${p}/timeline`, icon: FaClock, label: (l) => UI_TERMS.timeline[l] },
        { key: 'search', href: `${p}/search`, icon: FaSearch, label: (l) => UI_TERMS.search[l] },
      ],
    },
    {
      key: 'data',
      items: [
        { key: 'convert', href: `${p}/convert`, icon: FaFileExcel, label: (l) => UI_TERMS.importExcel[l] },
        { key: 'import', href: `${p}/import`, icon: FaFileImport, label: (l) => UI_TERMS.importData[l] },
        { key: 'export', href: `${p}/export`, icon: FaFileExport, label: (l) => UI_TERMS.exportData[l] },
        { key: 'profiles', href: `${p}/profiles`, icon: FaFileAlt, label: (l) => UI_TERMS.formSettings[l] },
      ],
    },
    {
      key: 'developer',
      items: [
        { key: 'apiDocs', href: `/api-docs`, icon: FaBook, label: (_l, t) => t('items.apiDocs') },
      ],
    },
  ];
}

const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** The nav item whose href (or extra prefix) is the longest prefix of the current path. */
function activeItemKey(pathname: string, groups: NavGroup[]): string | null {
  let best: { key: string; len: number } | null = null;
  for (const item of groups.flatMap((g) => g.items)) {
    for (const prefix of [item.href, ...(item.also ?? [])]) {
      if (under(pathname, prefix) && (!best || prefix.length > best.len)) best = { key: item.key, len: prefix.length };
    }
  }
  return best?.key ?? null;
}

const isTypingTarget = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

export default function ProjectNav({ projectId, title }: { projectId: string; title: string | null }) {
  const t = useTranslations('ProjectNav');
  const locale = asLocale(useLocale());
  const { advanced } = useAdvancedMode();
  const pathname = usePathname();
  const router = useRouter();
  const groups = useMemo(() => projectNavGroups(projectId), [projectId]);
  const active = activeItemKey(pathname, groups);
  const overviewHref = `/projects/${projectId}`;
  const searchHref = `${overviewHref}/search`;
  const onSearchPage = pathname === searchHref;
  const label = (item: NavItem) => item.label(locale, t);

  const [openGroup, setOpenGroup] = useState<NavGroup['key'] | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState('');
  const navRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Close menus on navigation (state adjusted during render, not in an effect).
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setOpenGroup(null);
    setMobileOpen(false);
  }

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) setOpenGroup(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenGroup(null);
        setMobileOpen(false);
        return;
      }
      // "/" focuses search from anywhere in the project (unless the user is typing).
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target)) {
        const target = document.querySelector<HTMLInputElement>('[data-primary-search]') ?? searchRef.current;
        e.preventDefault();
        if (target && target.offsetParent !== null) {
          target.focus();
          target.select();
        } else {
          router.push(searchHref);
        }
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [router, searchHref]);

  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `${searchHref}?q=${encodeURIComponent(q)}` : searchHref);
    setQuery('');
    searchRef.current?.blur();
  };

  const linkClass = (isActive: boolean) =>
    `flex items-center gap-2 px-3 min-h-11 text-sm rounded-md transition-colors ${
      isActive
        ? 'bg-blue-50 text-blue-800 dark:bg-blue-900/40 dark:text-blue-100 font-medium'
        : 'text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-700'
    }`;

  return (
    <header
      ref={navRef}
      // Sticky only when the window is tall enough: at 200% zoom a fixed bar would take a third of the screen.
      className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 z-40 [@media(min-height:40rem)]:sticky [@media(min-height:40rem)]:top-0"
    >
      <div className="container mx-auto px-4 py-1">
        <div className="flex items-center gap-2">
          {/* Project identity */}
          <Link
            href="/projects"
            className="inline-flex items-center justify-center min-w-11 min-h-11 text-gray-600 dark:text-gray-300 hover:text-gray-800 dark:hover:text-gray-100 shrink-0"
            title={t('backToProjects')}
            aria-label={t('backToProjects')}
          >
            <FaFolder className="text-xl" aria-hidden />
          </Link>
          <div className="border-l border-gray-300 dark:border-gray-600 h-6 shrink-0" />
          <Link href={overviewHref} className="min-w-0 shrink hover:opacity-80 min-h-11 flex flex-col justify-center">
            <div className="text-base font-semibold text-gray-800 dark:text-gray-100 truncate max-w-[40vw] lg:max-w-xs">
              {title || t('project')}
            </div>
            {advanced && <div className="text-xs text-gray-600 dark:text-gray-300 font-mono">ID: {projectId}</div>}
          </Link>

          {/* Desktop navigation */}
          <nav className="hidden lg:flex items-center gap-1 ml-2" aria-label={t('projectMenu')}>
            <Link href={overviewHref} className={linkClass(pathname === overviewHref)} aria-current={pathname === overviewHref ? 'page' : undefined}>
              <FaHome aria-hidden />
              <span>{t('overview')}</span>
            </Link>
            {groups.map((group) => {
              const groupActive = group.items.some((i) => i.key === active);
              const open = openGroup === group.key;
              return (
                <div key={group.key} className="relative">
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={`nav-group-${group.key}`}
                    onClick={() => setOpenGroup(open ? null : group.key)}
                    className={`flex items-center gap-2 px-3 min-h-11 text-sm rounded-md transition-colors whitespace-nowrap ${
                      groupActive
                        ? 'text-blue-800 dark:text-blue-100 font-medium bg-blue-50 dark:bg-blue-900/40'
                        : 'text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-700'
                    } ${group.key === 'developer' ? 'text-gray-600 dark:text-gray-300' : ''}`}
                  >
                    <span>{t(`groups.${group.key}`)}</span>
                    <FaChevronDown aria-hidden className={`text-xs transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {open && (
                    <div
                      id={`nav-group-${group.key}`}
                      className={`absolute mt-1 w-60 bg-white dark:bg-gray-800 rounded-lg shadow-lg dark:shadow-gray-900 border border-gray-200 dark:border-gray-700 p-1 z-50 ${
                        group.key === 'developer' ? 'right-0' : 'left-0'
                      }`}
                    >
                      {group.key === 'developer' && (
                        <p className="px-3 py-1 text-xs text-gray-600 dark:text-gray-300">{t('developerHint')}</p>
                      )}
                      {group.items.map((item) => (
                        <Link
                          key={item.key}
                          href={item.href}
                          className={linkClass(active === item.key)}
                          aria-current={active === item.key ? 'page' : undefined}
                        >
                          <item.icon className="shrink-0" />
                          <span>{label(item)}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Search + menu button */}
          <div className="ml-auto flex items-center gap-1 min-w-0">
            {!onSearchPage && (
              <>
                {/* Full search box only when there is room; otherwise an icon that opens the search page. */}
                <form onSubmit={submitSearch} role="search" className="relative hidden xl:[@media(min-height:40rem)]:block w-64">
                  <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm" aria-hidden />
                  <input
                    ref={searchRef}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('searchPlaceholder')}
                    aria-label={t('searchPlaceholder')}
                    className="w-full pl-9 pr-10 py-2 text-sm rounded-md border border-gray-400 dark:border-gray-500 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 placeholder-gray-600 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <kbd
                    title={t('searchShortcut')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-1.5 text-xs rounded border border-gray-400 dark:border-gray-500 text-gray-600 dark:text-gray-300"
                  >
                    /
                  </kbd>
                </form>
                <Link
                  href={searchHref}
                  className="xl:[@media(min-height:40rem)]:hidden inline-flex items-center justify-center min-w-11 min-h-11 rounded-md text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
                  aria-label={t('searchPlaceholder')}
                  title={t('searchPlaceholder')}
                >
                  <FaSearch aria-hidden />
                </Link>
              </>
            )}
            <button
              type="button"
              className="lg:hidden inline-flex items-center gap-2 min-h-11 px-3 rounded-md text-sm text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700"
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-expanded={mobileOpen}
              aria-controls="project-menu"
            >
              {mobileOpen ? <FaTimes aria-hidden /> : <FaBars aria-hidden />}
              <span>{mobileOpen ? t('close') : t('menu')}</span>
            </button>
          </div>
        </div>

        {/* Narrow-screen menu (the only menu button on project pages) */}
        {mobileOpen && (
          <nav
            id="project-menu"
            className="lg:hidden mt-1 pb-2 border-t border-gray-200 dark:border-gray-700 pt-2 space-y-3 max-h-[80vh] overflow-y-auto"
            aria-label={t('projectMenu')}
          >
            <Link href={overviewHref} className={linkClass(pathname === overviewHref)}>
              <FaHome aria-hidden />
              <span>{t('overview')}</span>
            </Link>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              {groups.map((group) => (
                <div key={group.key}>
                  <div className="px-3 pb-1 text-xs font-semibold tracking-wide text-gray-600 dark:text-gray-300">
                    {t(`groups.${group.key}`)}
                  </div>
                  {group.items.map((item) => (
                    <Link
                      key={item.key}
                      href={item.href}
                      className={linkClass(active === item.key)}
                      aria-current={active === item.key ? 'page' : undefined}
                    >
                      <item.icon className="shrink-0" />
                      <span>{label(item)}</span>
                    </Link>
                  ))}
                </div>
              ))}
            </div>
            <div className="md:hidden border-t border-gray-200 dark:border-gray-700 pt-2">
              <SiteSettings />
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
