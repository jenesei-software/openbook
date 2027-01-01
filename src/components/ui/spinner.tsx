/**
 * Animated "ring-resize" spinner from SVG Spinners.
 * Source: https://github.com/n3r4zzurr0/svg-spinners
 * Copyright (c) Utkarsh Verma. MIT License, see spinner.LICENSE.txt.
 */
export function SpinnerGlyph() {
  return (
    <svg viewBox='0 0 24 24' className='block h-full w-full' fill='none' stroke='currentColor' aria-hidden='true'>
      <g className='ob-ring-spinner'>
        <circle cx='12' cy='12' r='9.5' fill='none' strokeWidth='3' className='ob-ring-spinner-circle' />
      </g>
    </svg>
  );
}
