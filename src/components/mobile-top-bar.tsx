import { Button as GlassButton, Toolbar, ToolbarGroup } from '@onlymoein/liquidglass';
import type { CSSProperties, ReactNode } from 'react';
import { Loader } from './ui/core';
import { useMediaQuery } from './ui/hooks';
import { ArrowLeft } from './ui/icon/index';

export interface MobileTopBarAction {
  id: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  loading?: boolean;
  disabled?: boolean;
}

interface MobileTopBarProps {
  title?: string;
  subtitle?: ReactNode;
  actions?: MobileTopBarAction[];
  back?: {
    label: string;
    onClick: () => void;
  };
  fullBleed?: boolean;
}

/** Sticky mobile top bar with liquidglass buttons; on iOS the native scroll-edge effect handles the top blur. */
function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function MobileTopBar({ title, subtitle, actions, back, fullBleed = true }: MobileTopBarProps) {
  const isMobile = useMediaQuery('(max-width: 639px)');
  if (!isMobile) return null;
  const toolbarEdge = isIOSDevice() ? 'none' : 'soft';

  const style: CSSProperties = {
    top: 0,
    zIndex: 30,
    paddingTop: 'calc(env(safe-area-inset-top) + 8px)',
    paddingBottom: 8,
    paddingLeft: 'var(--ob-page-pad)',
    paddingRight: 'var(--ob-page-pad)',
    marginLeft: fullBleed ? 'calc(var(--ob-page-pad) * -1)' : 0,
    marginRight: fullBleed ? 'calc(var(--ob-page-pad) * -1)' : 0,
  };

  return (
    <Toolbar edge={toolbarEdge} aria-label={title ?? back?.label} className='ob-mobile-topbar' style={style}>
      <div className='flex min-h-[44px] min-w-0 flex-1 items-center'>
        {back ? (
          <ToolbarGroup>
            <GlassButton
              icon={<ArrowLeft size={20} />}
              tint='var(--accent)'
              onClick={back.onClick}
              className='font-semibold'
            >
              {back.label}
            </GlassButton>
          </ToolbarGroup>
        ) : (
          <div className='flex min-w-0 flex-1 flex-col justify-center'>
            {title && (
              <h1 className='truncate text-2xl font-bold leading-tight tracking-tight text-[var(--foreground)]'>
                {title}
              </h1>
            )}
            {subtitle &&
              (typeof subtitle === 'string' ? (
                <p className='mt-1 text-sm text-[var(--muted)]'>{subtitle}</p>
              ) : (
                <div className='mt-1 min-w-0'>{subtitle}</div>
              ))}
          </div>
        )}
      </div>

      {!back && actions && actions.length > 0 && (
        <div className='flex shrink-0 items-center gap-2'>
          {actions.map((action) => (
            <ToolbarGroup key={action.id}>
              <GlassButton
                aria-label={action.label}
                title={action.label}
                disabled={action.disabled || action.loading}
                icon={action.loading ? <Loader size={26} color='current' /> : action.icon}
                onClick={action.onClick}
              />
            </ToolbarGroup>
          ))}
        </div>
      )}
    </Toolbar>
  );
}
