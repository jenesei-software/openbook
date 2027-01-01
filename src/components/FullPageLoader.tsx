import { Loader } from '@ui/core';

/** Full-viewport loading state: just a centered spinner, no card or icon frame. */
export function FullPageLoader() {
  return (
    <div className='fixed inset-0 z-[100] flex items-center justify-center bg-[var(--background)]'>
      <Loader size='lg' />
    </div>
  );
}
