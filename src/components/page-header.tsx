import type { ReactNode } from 'react';
import { MobileTopBar, type MobileTopBarAction } from './mobile-top-bar';
import { useMediaQuery } from './ui/hooks';

interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  leading?: ReactNode;
  mobileActions?: MobileTopBarAction[];
}

export function PageHeader({ title, description, actions, leading, mobileActions }: PageHeaderProps) {
  const isMobile = useMediaQuery('(max-width: 639px)');

  if (isMobile) {
    return <MobileTopBar title={title} subtitle={description} actions={mobileActions} />;
  }

  return (
    <div className='flex items-start justify-between gap-3'>
      <div className='flex min-w-0 flex-1 items-start gap-2'>
        {leading}
        <div className='min-w-0 flex-1'>
          <h1 className='truncate text-2xl font-bold tracking-tight sm:text-3xl'>{title}</h1>
          {description &&
            (typeof description === 'string' ? (
              <p className='mt-1 text-sm text-[var(--muted)]'>{description}</p>
            ) : (
              <div className='mt-1'>{description}</div>
            ))}
        </div>
      </div>
      {actions && <div className='flex shrink-0 flex-wrap items-center justify-end gap-2'>{actions}</div>}
    </div>
  );
}
