import { formatBytes } from '../lib/data/status';
import { useI18n } from '../lib/i18n/i18n';
import { cn } from './ui/core';

interface StorageMeterProps {
  used: number;
  quota: number;
  className?: string;
}

/** Compact storage usage bar with label and percentage, shared by downloads and settings. */
export function StorageMeter({ used, quota, className }: StorageMeterProps) {
  const { t } = useI18n();
  const hasQuota = quota > 0;
  const ratio = hasQuota ? Math.min(1, Math.max(0, used / quota)) : 0;
  const fill = ratio > 0 ? Math.max(2, ratio * 100) : 0;
  const low = ratio >= 0.9;
  const medium = ratio >= 0.7 && !low;
  const percent = hasQuota ? (ratio > 0 && ratio < 0.001 ? '<0.1%' : `${Math.round(ratio * 100)}%`) : null;

  return (
    <div className={cn('min-w-0', className)}>
      <div className='flex items-baseline justify-between gap-2 text-xs'>
        <span className='min-w-0 truncate text-[var(--muted)]'>
          {hasQuota
            ? t('downloads.storageUsed', { used: formatBytes(used), quota: formatBytes(quota) })
            : t('downloads.storageUnknown')}
        </span>
        {percent && <span className='shrink-0 font-semibold tabular-nums text-[var(--foreground)]'>{percent}</span>}
      </div>
      {hasQuota && (
        <div className='mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--default)]' aria-hidden='true'>
          <div
            className='ob-battery-fill h-full rounded-full transition-[width] duration-700 ease-out'
            style={{
              width: `${fill}%`,
              backgroundColor: low ? 'var(--danger,#dc2626)' : medium ? 'var(--warning,#d97706)' : 'var(--accent)',
            }}
          />
        </div>
      )}
    </div>
  );
}
