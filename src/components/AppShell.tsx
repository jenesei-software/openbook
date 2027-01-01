import { Link, useRouterState } from '@tanstack/react-router';
import { ActionIcon, cn, Divider, Modal, Stack } from '@ui/core';
import { modals } from '@ui/modals';
import { type ReactNode, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import type { MessageKey } from '../lib/messages';
import { useQueueList } from '../lib/queries';
import { useSettingsStore } from '../lib/settings';
import {
  BookOpen,
  ChevronRight,
  Download,
  Ellipsis,
  Home,
  Library,
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
  Wifi,
  WifiOff,
} from './ui/icon';

interface NavItem {
  to: string;
  label: MessageKey;
  icon: typeof Home;
}

const PRIMARY_NAV: NavItem[] = [
  { to: '/', label: 'nav.home', icon: Home },
  { to: '/library', label: 'nav.library', icon: Library },
  { to: '/downloads', label: 'nav.downloads', icon: Download },
];

const SIDEBAR_NAV: NavItem[] = [...PRIMARY_NAV, { to: '/settings', label: 'nav.settings', icon: Settings }];

type MobileSection = 'home' | 'library' | 'downloads' | 'more';

function isActivePath(pathname: string, to: string): boolean {
  if (to === '/') return pathname === '/';
  if (to === '/library')
    return pathname === '/library' || pathname.startsWith('/library/') || pathname.startsWith('/book/');
  return pathname === to || pathname.startsWith(`${to}/`);
}

function mobileSection(pathname: string): MobileSection {
  if (pathname === '/') return 'home';
  if (pathname === '/library' || pathname.startsWith('/library/') || pathname.startsWith('/book/')) return 'library';
  if (pathname === '/downloads' || pathname.startsWith('/downloads/')) return 'downloads';
  return 'more';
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
  const { session, signOut } = useAuth();
  const { appearance, updateAppearance } = useSettingsStore();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [moreOpen, setMoreOpen] = useState(false);
  const section = mobileSection(pathname);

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
    setMoreOpen(false);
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

  const LinkComponent = Link as any;

  return (
    <div className='min-h-screen bg-[var(--background)] text-[var(--foreground)]'>
      <aside className='ob-sidebar fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-[var(--separator)] bg-[var(--background-secondary)] p-3 md:flex'>
        <Link to='/' className='flex items-center gap-2 rounded-xl px-2 py-2'>
          <span className='flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-foreground)]'>
            <BookOpen size={20} />
          </span>
          <span className='text-lg font-bold tracking-tight'>OpenBook</span>
        </Link>

        <nav className='mt-4 flex flex-1 flex-col gap-1'>
          {SIDEBAR_NAV.map((item) => {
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
          <OnlineBadge />
          <div className='min-w-0 px-1'>
            <div className='truncate text-sm font-semibold'>{session?.userName}</div>
            <div className='truncate text-xs text-[var(--muted)]'>{session?.serverName || session?.serverUrl}</div>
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
              aria-label={t('nav.signOut')}
              title={t('nav.signOut')}
              onClick={confirmSignOut}
            >
              <LogOut size={18} />
            </ActionIcon>
          </div>
        </div>
      </aside>

      <main className='ui-shell-main'>
        <div className='mx-auto w-full max-w-[1320px] px-4 py-4 sm:px-6 sm:py-6 lg:px-8'>{children}</div>
      </main>

      <nav
        aria-label='OpenBook'
        className='fixed inset-x-0 bottom-0 z-50 px-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] md:hidden'
      >
        <div
          className='relative mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-stretch gap-1 rounded-full border border-[var(--border)] p-1.5 shadow-[0_8px_30px_rgb(0_0_0/0.14)] backdrop-blur-2xl'
          style={{ backgroundColor: 'color-mix(in oklab, var(--surface) 78%, transparent)' }}
        >
          <span
            aria-hidden='true'
            className='pointer-events-none absolute inset-0 rounded-full bg-gradient-to-b from-[color-mix(in_oklab,var(--foreground)_8%,transparent)] to-transparent'
          />
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = section === (item.to === '/' ? 'home' : item.to === '/library' ? 'library' : 'downloads');
            return (
              <LinkComponent
                key={item.to}
                to={item.to}
                preload='render'
                aria-current={active ? 'page' : undefined}
                aria-label={t(item.label)}
                className={cn(
                  'relative flex min-w-[62px] items-center justify-center rounded-full px-2.5 py-3 transition-colors',
                  active ? 'text-[var(--accent)]' : 'text-[var(--muted)] hover:text-[var(--foreground)]',
                )}
              >
                {active && (
                  <span
                    aria-hidden='true'
                    className='absolute inset-0 rounded-full bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]/15'
                  />
                )}
                <Icon className='relative' size={26} strokeWidth={active ? 2.4 : 2} />
              </LinkComponent>
            );
          })}
          <button
            type='button'
            aria-haspopup='dialog'
            aria-expanded={moreOpen}
            aria-label={t('nav.more')}
            onClick={() => setMoreOpen(true)}
            className={cn(
              'relative flex min-w-[62px] cursor-pointer items-center justify-center rounded-full px-2.5 py-3 transition-colors',
              section === 'more' || moreOpen
                ? 'text-[var(--accent)]'
                : 'text-[var(--muted)] hover:text-[var(--foreground)]',
            )}
          >
            {(section === 'more' || moreOpen) && (
              <span
                aria-hidden='true'
                className='absolute inset-0 rounded-full bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]/15'
              />
            )}
            <Ellipsis className='relative' size={26} strokeWidth={section === 'more' || moreOpen ? 2.4 : 2} />
          </button>
        </div>
      </nav>

      <Modal opened={moreOpen} onClose={() => setMoreOpen(false)} title={t('nav.more')} size='sm'>
        <Stack gap='xs'>
          <div className='mb-1 flex min-w-0 items-center gap-3 px-1'>
            <span className='flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-sm font-semibold text-[var(--accent)]'>
              {(session?.userName ?? '?').slice(0, 2).toUpperCase()}
            </span>
            <span className='min-w-0 flex-1 truncate text-sm font-medium text-[var(--foreground)]'>
              {session?.userName}
            </span>
          </div>

          <Link
            to='/settings'
            preload='render'
            onClick={() => setMoreOpen(false)}
            className={cn(
              'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition',
              section === 'more'
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]',
            )}
          >
            <span className='flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]'>
              <Settings size={18} />
            </span>
            <span className='min-w-0 flex-1'>{t('nav.settings')}</span>
            <ChevronRight size={16} className='shrink-0 text-[var(--muted)]' />
          </Link>

          <Divider />

          <button
            type='button'
            onClick={() => updateAppearance({ theme: nextTheme })}
            className='flex w-full cursor-pointer items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left text-sm font-medium text-[var(--foreground)] transition hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]'
          >
            <span className='flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]'>
              {themeIcon}
            </span>
            <span className='min-w-0 flex-1'>
              {t('settings.theme')}: {themeLabel}
            </span>
            <ChevronRight size={16} className='shrink-0 text-[var(--muted)]' />
          </button>

          <button
            type='button'
            onClick={confirmSignOut}
            className='flex w-full cursor-pointer items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left text-sm font-medium text-[var(--danger)] transition hover:border-[var(--danger)] hover:bg-[var(--danger-soft)]'
          >
            <span className='flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--danger-soft)] text-[var(--danger)]'>
              <LogOut size={18} />
            </span>
            <span className='min-w-0 flex-1'>{t('nav.signOut')}</span>
          </button>
        </Stack>
      </Modal>
    </div>
  );
}
