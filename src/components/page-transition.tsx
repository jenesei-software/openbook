import { useRouterState } from '@tanstack/react-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  getPageTransitionDirection,
  getTransitionFolder,
  type PageTransitionDirection,
} from '../lib/app/transition-direction';
import { getDb } from '../lib/data/db';

type PageTransitionPhase = 'idle' | 'pending' | PageTransitionDirection;

function folderParent(folderId: string): string | null {
  try {
    return getDb().folders.get(folderId)?.parentId ?? null;
  } catch {
    return null;
  }
}

function TransitionFrame({
  direction,
  navigationKey,
  children,
}: {
  direction: PageTransitionDirection | null;
  navigationKey: string;
  children: ReactNode;
}) {
  // Keep the freshly mounted route hidden for one painted frame so the animation
  // starts on time even on slower mobile browsers.
  const [phase, setPhase] = useState<PageTransitionPhase>(direction ? 'pending' : 'idle');
  const [lastNavigationKey, setLastNavigationKey] = useState(navigationKey);

  // Folder navigation keeps the same pathname, so the frame is not remounted by the
  // route key. Reset the phase during render to avoid a visible jump before the animation.
  if (lastNavigationKey !== navigationKey) {
    setLastNavigationKey(navigationKey);
    setPhase(direction ? 'pending' : 'idle');
  }

  useEffect(() => {
    if (phase !== 'pending' || !direction) return;
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => setPhase(direction));
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [direction, phase]);

  const className =
    phase === 'pending'
      ? 'page-transition page-transition--pending'
      : phase === 'idle'
        ? 'page-transition'
        : `page-transition page-transition--${phase}`;

  return (
    <div
      className={className}
      onAnimationEnd={() => {
        if (phase !== 'pending' && phase !== 'idle') setPhase('idle');
      }}
    >
      {children}
    </div>
  );
}

export function PageTransition({ children }: { children: ReactNode }) {
  const navigationKey = useRouterState({
    select: (state) => {
      const pathname = state.location.pathname;
      const folder = getTransitionFolder(pathname, state.location.search);
      return `${pathname}\u0000${folder ?? ''}`;
    },
  });
  const separator = navigationKey.indexOf('\u0000');
  const pathname = separator === -1 ? navigationKey : navigationKey.slice(0, separator);
  const folderParam = separator === -1 ? '' : navigationKey.slice(separator + 1);
  const folder = folderParam || null;

  const state = useRef<{
    navigationKey: string | null;
    pathname: string | null;
    folder: string | null;
    direction: PageTransitionDirection | null;
  }>({ navigationKey: null, pathname: null, folder: null, direction: null });

  if (state.current.navigationKey !== navigationKey) {
    const direction =
      state.current.pathname === null
        ? null
        : getPageTransitionDirection(state.current.pathname, pathname, state.current.folder, folder, folderParent);
    state.current = { navigationKey, pathname, folder, direction };
  }

  const direction = state.current.direction;
  return (
    <TransitionFrame key={pathname} navigationKey={navigationKey} direction={direction}>
      {children}
    </TransitionFrame>
  );
}
