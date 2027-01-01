import { cn } from '@ui/core';

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden='true' className={cn('ob-skeleton rounded-lg', className)} />;
}

export function BookCardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)} aria-hidden='true'>
      <Skeleton className='aspect-[2/3] w-full rounded-[calc(var(--radius)*1.5)]' />
      <Skeleton className='h-3.5 w-11/12' />
      <Skeleton className='h-3 w-1/2' />
    </div>
  );
}

export function BookGridSkeleton({ columns, rows = 2 }: { columns: number; rows?: number }) {
  return (
    <div
      className='grid gap-x-3 gap-y-5'
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      role='status'
      aria-label='Loading'
    >
      {Array.from({ length: columns * rows }).map((_, index) => (
        <BookCardSkeleton key={index} />
      ))}
    </div>
  );
}

export function HomeSkeleton() {
  return (
    <div className='flex flex-col gap-7' role='status' aria-label='Loading'>
      {[0, 1].map((shelf) => (
        <section key={shelf} className='flex flex-col gap-3'>
          <Skeleton className='h-5 w-44' />
          <div className='flex gap-3 overflow-hidden'>
            {Array.from({ length: 7 }).map((_, index) => (
              <BookCardSkeleton key={index} className='w-[132px] shrink-0 sm:w-[150px]' />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function BookDetailSkeleton() {
  return (
    <div className='flex flex-col gap-5' role='status' aria-label='Loading'>
      <Skeleton className='h-8 w-32 rounded-full' />
      <div className='rounded-[calc(var(--radius)*1.5)] border border-[var(--border)] bg-[var(--surface)] p-5'>
        <div className='flex flex-col gap-5 sm:flex-row sm:items-start'>
          <Skeleton className='mx-auto aspect-[2/3] w-[170px] shrink-0 rounded-[calc(var(--radius)*1.5)] sm:mx-0 sm:w-[190px]' />
          <div className='flex min-w-0 flex-1 flex-col gap-3'>
            <Skeleton className='h-8 w-4/5' />
            <Skeleton className='h-4 w-2/5' />
            <div className='flex gap-2'>
              <Skeleton className='h-6 w-20 rounded-full' />
              <Skeleton className='h-6 w-24 rounded-full' />
              <Skeleton className='h-6 w-28 rounded-full' />
            </div>
            <Skeleton className='h-2 w-full rounded-full' />
            <div className='flex flex-wrap gap-2'>
              <Skeleton className='h-9 w-32 rounded-full' />
              <Skeleton className='h-9 w-44 rounded-full' />
              <Skeleton className='h-9 w-40 rounded-full' />
            </div>
            <div className='flex flex-wrap gap-2'>
              <Skeleton className='h-9 w-40 rounded-full' />
              <Skeleton className='h-9 w-44 rounded-full' />
            </div>
          </div>
        </div>
      </div>
      <div className='rounded-[calc(var(--radius)*1.5)] border border-[var(--border)] bg-[var(--surface)] p-5'>
        <Skeleton className='h-5 w-28' />
        <Skeleton className='mt-3 h-4 w-full' />
        <Skeleton className='mt-2 h-4 w-5/6' />
        <Skeleton className='mt-2 h-4 w-2/3' />
      </div>
    </div>
  );
}
