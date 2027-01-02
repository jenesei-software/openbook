import { Button as GlassButton, ToolbarGroup } from '@onlymoein/liquidglass';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '../components/ui/core';
import { useMediaQuery } from '../components/ui/hooks';
import type { ReaderThemeColors } from '../lib/app/settings';

interface ReaderChromeButtonProps {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  theme: ReaderThemeColors;
  className?: string;
}

/** Reader control: liquidglass button on mobile, the app's regular icon button on desktop. */
export function ReaderChromeButton({ label, icon, onClick, theme, className }: ReaderChromeButtonProps) {
  const isMobile = useMediaQuery('(max-width: 639px)');

  if (isMobile) {
    const style = {
      '--lg-foreground': theme.fg,
      '--lg-glass-tinted': theme.bg,
      '--lg-glass-active': `${theme.fg}22`,
      '--lg-fill': theme.accent,
      '--lg-transparency': 0.35,
    } as CSSProperties;
    return (
      <ToolbarGroup className={className} style={style}>
        <GlassButton aria-label={label} title={label} icon={icon} onClick={onClick} />
      </ToolbarGroup>
    );
  }

  return (
    <button type='button' className={cn('ob-reader-btn', className)} aria-label={label} title={label} onClick={onClick}>
      {icon}
    </button>
  );
}
