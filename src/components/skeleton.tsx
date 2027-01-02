import { cn } from './ui/core';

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

export function BookGridSkeleton({ columns, rows = 2 }: { columns?: number; rows?: number }) {
  const count = columns ? columns * rows : 12;
  return (
    <div
      className={cn(
        'grid gap-x-3 gap-y-5',
        !columns &&
          'grid-cols-[repeat(auto-fill,minmax(100px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(126px,1fr))]',
      )}
      style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
      role='status'
      aria-label='Loading'
    >
      {Array.from({ length: count }).map((_, index) => (
        <BookCardSkeleton key={index} />
      ))}
    </div>
  );
}

export function PageHeaderSkeleton({ withDescription = false }: { withDescription?: boolean }) {
  return (
    <div className='ob-mobile-safe-top flex items-start justify-between gap-3'>
      <div className='min-w-0 flex-1'>
        <Skeleton className='h-8 w-36 sm:h-9 sm:w-44' />
        {withDescription && (
          <div className='mt-1.5 flex gap-1.5'>
            <Skeleton className='h-5 w-20 rounded-full' />
            <Skeleton className='h-5 w-24 rounded-full' />
          </div>
        )}
      </div>
      <Skeleton className='h-9 w-9 shrink-0 rounded-full' />
    </div>
  );
}

/** Same library page shell as LibraryPage, used while the route chunk itself is loading. */
export function LibrarySkeleton() {
  return (
    <div className='flex flex-col gap-4' role='status' aria-label='Loading'>
      <PageHeaderSkeleton withDescription />
      <div className='grid gap-2 md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_210px_200px]'>
        <Skeleton className='h-10 w-full rounded-xl md:col-span-2 lg:col-span-1' />
        <Skeleton className='hidden h-10 w-full rounded-xl md:block' />
        <Skeleton className='hidden h-10 w-full rounded-xl lg:block' />
      </div>
      <div className='flex gap-1.5 overflow-hidden'>
        {['w-14', 'w-20', 'w-24', 'w-16', 'w-12', 'w-28'].map((width) => (
          <Skeleton key={width} className={cn('h-7 shrink-0 rounded-full', width)} />
        ))}
      </div>
      <BookGridSkeleton rows={3} />
    </div>
  );
}

export function HomePageSkeleton() {
  return (
    <div className='flex flex-col gap-5' role='status' aria-label='Loading'>
      <PageHeaderSkeleton />
      <HomeSkeleton />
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
    <div className='ob-mobile-safe-top -mx-4 flex flex-col gap-5 sm:mx-0' role='status' aria-label='Loading'>
      <Skeleton className='mx-4 h-8 w-32 rounded-full sm:mx-0' />
      <div className='rounded-[calc(var(--radius)*1.5)] border border-[var(--border)] bg-[var(--surface)] p-5 max-sm:!rounded-none max-sm:!border-0'>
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
      <div className='rounded-[calc(var(--radius)*1.5)] border border-[var(--border)] bg-[var(--surface)] p-5 max-sm:!rounded-none max-sm:!border-0'>
        <Skeleton className='h-5 w-28' />
        <Skeleton className='mt-3 h-4 w-full' />
        <Skeleton className='mt-2 h-4 w-5/6' />
        <Skeleton className='mt-2 h-4 w-2/3' />
      </div>
    </div>
  );
}
