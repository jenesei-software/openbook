import { type ReactNode, type PointerEvent as ReactPointerEvent, useRef } from 'react';
import { cn } from './ui/core';

interface HScrollProps {
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
  grid?: boolean;
}

/**
 * Horizontal scroller with touch/trackpad support plus click-and-drag for mice.
 * Vertical page scrolling is never hijacked.
 */
export function HScroll({ children, className, ariaLabel, grid = false }: HScrollProps) {
  const dragRef = useRef<{ pointerId: number; startX: number; startLeft: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const element = event.currentTarget;
    if (element.scrollWidth <= element.clientWidth) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startLeft: element.scrollLeft,
      moved: false,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const dx = event.clientX - state.startX;
    if (!state.moved && Math.abs(dx) > 5) {
      state.moved = true;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture can fail if the pointer was released concurrently.
      }
    }
    if (state.moved) {
      event.currentTarget.scrollLeft = state.startLeft - dx;
    }
  };

  const finishDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const state = dragRef.current;
    if (!state) return;
    if (state.pointerId === event.pointerId) {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore.
      }
      if (state.moved) suppressClickRef.current = true;
      dragRef.current = null;
    }
  };

  return (
    <section
      aria-label={ariaLabel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onPointerLeave={(event) => {
        if (dragRef.current && event.buttons === 0) finishDrag(event);
      }}
      onClickCapture={(event) => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onDragStart={(event) => event.preventDefault()}
      className={cn(
        'ob-hscroll hide-scrollbar select-none overflow-x-auto overscroll-x-contain outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40',
        grid ? 'grid' : 'flex',
        className,
      )}
    >
      {children}
    </section>
  );
}
