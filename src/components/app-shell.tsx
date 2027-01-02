import { TabBar } from '@onlymoein/liquidglass';
import { Link, useRouterState } from '@tanstack/react-router';
import type { CSSProperties, ReactNode } from 'react';
import { useAuth } from '../lib/app/auth';
import { useSettingsStore } from '../lib/app/settings';
import { useItems, useQueueList, useVisibleCollections } from '../lib/data/queries';
import { useI18n } from '../lib/i18n/i18n';
import type { MessageKey } from '../lib/i18n/messages';
import { AppLogo } from './app-logo';
import { ActionIcon, cn } from './ui/core';
import {
  Download,
  Home,
  LayoutGrid,
  Library,
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
  Wifi,
  WifiOff,
} from './ui/icon/index';
import { modals } from './ui/modals';

interface NavItem {
  to: string;
  label: MessageKey;
  icon: typeof Home;
}

const PRIMARY_NAV: NavItem[] = [
  { to: '/', label: 'nav.home', icon: Home },
  { to: '/library', label: 'nav.library', icon: Library },
  { to: '/collections', label: 'nav.collections', icon: LayoutGrid },
  { to: '/downloads', label: 'nav.downloads', icon: Download },
];

const SIDEBAR_NAV: NavItem[] = [...PRIMARY_NAV, { to: '/settings', label: 'nav.settings', icon: Settings }];

type MobileSection = 'home' | 'library' | 'collections' | 'downloads' | 'settings';

const LinkComponent = Link as any;

function MobileTabLink({ href, ...props }: { href: string } & Record<string, unknown>) {
  return <LinkComponent to={href} preload='render' {...props} />;
}

function isActivePath(pathname: string, to: string): boolean {
  if (to === '/') return pathname === '/';
  if (to === '/library')
    return pathname === '/library' || pathname.startsWith('/library/') || pathname.startsWith('/book/');
  if (to === '/collections')
    return pathname === '/collections' || pathname.startsWith('/collections/') || pathname.startsWith('/collection/');
  return pathname === to || pathname.startsWith(`${to}/`);
}

function mobileSection(pathname: string): MobileSection {
  if (pathname === '/') return 'home';
  if (pathname === '/collections' || pathname.startsWith('/collections/') || pathname.startsWith('/collection/'))
    return 'collections';
  if (pathname === '/library' || pathname.startsWith('/library/') || pathname.startsWith('/book/')) return 'library';
  if (pathname === '/downloads' || pathname.startsWith('/downloads/')) return 'downloads';
  return 'settings';
}

export function OnlineBadge({ compact = false }: { compact?: boolean }) {
  const { online, syncing } = useAuth();
  const queue = useQueueList();
  const { t } = useI18n();
  const pending = queue.length;

  let label = online ? t('downloads.synced') : t('downloads.offline');
  if (online && syncing) label = t('common.loading');
  if (online && pending > 0) label = t('downloads.pending', { count: pending });

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium',
        !online
          ? 'bg-[var(--warning-soft,rgba(217,119,6,0.14))] text-[var(--warning,#b45309)]'
          : pending > 0
            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
            : 'bg-[var(--default)] text-[var(--muted)]',
      )}
      title={label}
    >
      {online ? <Wifi size={13} /> : <WifiOff size={13} />}
      {!compact && <span className='max-w-[180px] truncate'>{label}</span>}
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { session, localMode, signOut } = useAuth();
  const { appearance, updateAppearance } = useSettingsStore();
  const visibleCollections = useVisibleCollections();
  const items = useItems();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const section = mobileSection(pathname);
  const showCollections = !localMode && visibleCollections.length > 0;
  const showDownloads = !localMode || items.some((item) => item.source === 'local');

  const themeIcon =
    appearance.theme === 'light' ? (
      <Sun size={18} />
    ) : appearance.theme === 'dark' ? (
      <Moon size={18} />
    ) : (
      <Monitor size={18} />
    );
  const nextTheme = appearance.theme === 'auto' ? 'light' : appearance.theme === 'light' ? 'dark' : 'auto';
  const themeLabel = t(
    appearance.theme === 'light'
      ? 'settings.themeLight'
      : appearance.theme === 'dark'
        ? 'settings.themeDark'
        : 'settings.themeAuto',
  );

  const confirmSignOut = () => {
    if (localMode && !session) {
      modals.openConfirmModal({
        title: t('settings.localExitTitle'),
        children: <p className='text-sm text-[var(--muted)]'>{t('settings.localExitBody')}</p>,
        labels: { confirm: t('settings.localExit'), cancel: t('common.cancel') },
        confirmProps: { color: 'red' },
        onConfirm: () => {
          void signOut();
        },
      });
      return;
    }
    modals.openConfirmModal({
      title: t('settings.disconnectConfirmTitle'),
      children: <p className='text-sm text-[var(--muted)]'>{t('settings.disconnectConfirmBody')}</p>,
      labels: { confirm: t('settings.disconnect'), cancel: t('common.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () => {
        void signOut();
      },
    });
  };

  const mobileTabs = [
    {
      value: 'home',
      label: <span className='sr-only'>{t('nav.home')}</span>,
      icon: <Home strokeWidth={2.2} />,
      href: '/',
    },
    {
      value: 'library',
      label: <span className='sr-only'>{t('nav.library')}</span>,
      icon: <Library strokeWidth={2.2} />,
      href: '/library',
    },
    ...(showCollections
      ? [
          {
            value: 'collections',
            label: <span className='sr-only'>{t('nav.collections')}</span>,
            icon: <LayoutGrid strokeWidth={2.2} />,
            href: '/collections',
          },
        ]
      : []),
    ...(showDownloads
      ? [
          {
            value: 'downloads',
            label: <span className='sr-only'>{t('nav.downloads')}</span>,
            icon: <Download strokeWidth={2.2} />,
            href: '/downloads',
          },
        ]
      : []),
    {
      value: 'settings',
      label: <span className='sr-only'>{t('nav.settings')}</span>,
      icon: <Settings strokeWidth={2.2} />,
      href: '/settings',
    },
  ];
  const mobileTabBarStyle = {
    '--lg-tab-width': `min(72px, calc((100vw - 56px) / ${mobileTabs.length}))`,
    '--lg-tab-accent': 'var(--accent)',
  } as CSSProperties;

  return (
    <div className='min-h-screen bg-[var(--background)] text-[var(--foreground)]'>
      <div
        key={`${appearance.theme}-${appearance.themePreset}-${appearance.primaryColor}`}
        className='ob-status-tint'
        style={{ backgroundColor: 'var(--background)' }}
        aria-hidden='true'
      />
      <aside className='ob-sidebar fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-[var(--separator)] bg-[var(--background-secondary)] p-3 sm:flex'>
        <Link to='/' className='flex items-center gap-2 rounded-xl px-2 py-2'>
          <AppLogo size={36} />
          <span className='text-lg font-bold tracking-tight'>OpenBook</span>
        </Link>

        <nav className='mt-4 flex flex-1 flex-col gap-1'>
          {SIDEBAR_NAV.filter(
            (item) =>
              !(item.to === '/downloads' && !showDownloads) && !(item.to === '/collections' && !showCollections),
          ).map((item) => {
            const active = isActivePath(pathname, item.to);
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--foreground)] hover:bg-[var(--default)]',
                )}
              >
                <Icon size={18} />
                <span className='truncate'>{t(item.label)}</span>
              </Link>
            );
          })}
        </nav>

        <div className='flex flex-col gap-2 border-t border-[var(--separator)] pt-3'>
          {!localMode && <OnlineBadge />}
          <div className='min-w-0 px-1'>
            <div className='truncate text-sm font-semibold'>
              {session?.userName || (localMode ? t('nav.localLibrary') : '')}
            </div>
            <div className='truncate text-xs text-[var(--muted)]'>
              {session ? session.serverName || session.serverUrl : localMode ? t('auth.localHint') : ''}
            </div>
          </div>
          <div className='flex items-center gap-1'>
            <ActionIcon
              variant='default'
              aria-label={themeLabel}
              title={themeLabel}
              onClick={() => updateAppearance({ theme: nextTheme })}
            >
              {themeIcon}
            </ActionIcon>
            <ActionIcon
              variant='default'
              aria-label={localMode && !session ? t('settings.localExit') : t('nav.signOut')}
              title={localMode && !session ? t('settings.localExit') : t('nav.signOut')}
              onClick={confirmSignOut}
            >
              <LogOut size={18} />
            </ActionIcon>
          </div>
        </div>
      </aside>

      <main className='ui-shell-main'>
        <div className='mx-auto w-full max-w-[1400px] px-4 pb-4 sm:pt-6'>{children}</div>
      </main>

      <div className='pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] sm:hidden'>
        <TabBar
          aria-label='OpenBook'
          className='ob-mobile-tabbar pointer-events-auto'
          items={mobileTabs}
          link={MobileTabLink}
          value={section}
          style={mobileTabBarStyle}
        />
      </div>
    </div>
  );
}
