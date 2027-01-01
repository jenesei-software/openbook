import { useVirtualizer } from '@tanstack/react-virtual';
import { type ReactNode, useEffect, useRef } from 'react';
import { cn } from './ui/core';

interface VirtualListProps<T> {
  items: T[];
  estimateSize: number;
  getKey: (item: T, index: number) => string | number;
  renderItem: (item: T, index: number) => ReactNode;
  className?: string;
  overscan?: number;
  /** When set, the list scrolls to this item and keeps it in view. */
  scrollToIndex?: number | null;
}

/** Bounded scroll container that virtualizes long vertical lists. */
export function VirtualList<T>({
  items,
  estimateSize,
  getKey,
  renderItem,
  className,
  overscan = 8,
  scrollToIndex,
}: VirtualListProps<T>) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize,
    overscan,
    getItemKey: (index) => getKey(items[index], index),
  });

  useEffect(() => {
    if (scrollToIndex === null || scrollToIndex === undefined) return;
    if (scrollToIndex < 0 || scrollToIndex >= items.length) return;
    // Defer one frame so the list has rendered and the container has been measured.
    const frame = requestAnimationFrame(() => {
      virtualizer.scrollToIndex(scrollToIndex, { align: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollToIndex, items.length, virtualizer]);

  return (
    <div ref={parentRef} className={cn('overflow-y-auto overscroll-contain', className)}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
        {virtualizer.getVirtualItems().map((virtualRow) => (
          <div
            key={virtualRow.key}
            data-index={virtualRow.index}
            ref={virtualizer.measureElement}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${virtualRow.start}px)`,
            }}
          >
            {renderItem(items[virtualRow.index], virtualRow.index)}
          </div>
        ))}
      </div>
    </div>
  );
}
