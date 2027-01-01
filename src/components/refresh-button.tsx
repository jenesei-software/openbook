import { Button } from './ui/core';
import { LoaderCircle, RefreshCw } from './ui/icon/index';

interface RefreshButtonProps {
  loading: boolean;
  onClick: () => void;
  label: string;
}

/**
 * Header refresh/sync action: icon-only on mobile, icon + label on desktop.
 * While busy the icon is replaced by a spinner.
 */
export function RefreshButton({ loading, onClick, label }: RefreshButtonProps) {
  return (
    <Button
      variant='default'
      onClick={onClick}
      disabled={loading}
      aria-label={label}
      title={label}
      aria-busy={loading}
      className='px-2.5 sm:px-3'
    >
      {loading ? <LoaderCircle size={16} className='ob-spin' /> : <RefreshCw size={16} />}
      <span className='hidden sm:inline'>{label}</span>
    </Button>
  );
}
