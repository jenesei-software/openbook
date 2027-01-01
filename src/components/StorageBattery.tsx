import { cn } from '@ui/core';

interface StorageBatteryProps {
  used: number;
  quota: number;
  label: string;
  className?: string;
}

/** Phone-style storage battery: fills with the used share of the browser quota and animates in. */
export function StorageBattery({ used, quota, label, className }: StorageBatteryProps) {
  const ratio = quota > 0 ? Math.min(1, Math.max(0, used / quota)) : 0;
  const low = ratio >= 0.9;
  const medium = ratio >= 0.7 && !low;
  const fillWidth = ratio > 0 ? Math.max(6, ratio * 100) : 0;

  return (
    <span className={cn('inline-flex items-center gap-2', className)} title={label}>
      <span
        className={cn(
          'relative inline-flex h-[18px] w-[34px] shrink-0 items-center rounded-[5px] border-[1.5px] p-[2px]',
          low ? 'border-[var(--danger,#dc2626)]' : medium ? 'border-[var(--warning,#d97706)]' : 'border-[var(--muted)]',
        )}
        aria-hidden='true'
      >
        <span
          className={cn(
            'absolute -right-[4px] h-[7px] w-[3px] rounded-r-[2px]',
            low ? 'bg-[var(--danger,#dc2626)]' : medium ? 'bg-[var(--warning,#d97706)]' : 'bg-[var(--muted)]',
          )}
        />
        <span
          className='block h-full rounded-[2px] transition-[width] duration-700 ease-out ob-battery-fill origin-left'
          style={{
            width: `${fillWidth}%`,
            backgroundColor: low ? 'var(--danger,#dc2626)' : medium ? 'var(--warning,#d97706)' : 'var(--accent)',
          }}
        />
      </span>
      <span className='min-w-0 truncate text-xs tabular-nums text-[var(--muted)]'>{label}</span>
    </span>
  );
}
