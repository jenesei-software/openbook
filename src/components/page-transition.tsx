import { useRouterState } from '@tanstack/react-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { getPageTransitionDirection, type PageTransitionDirection } from '../lib/app/transition-direction';

type PageTransitionPhase = 'idle' | 'pending' | PageTransitionDirection;

function TransitionFrame({ direction, children }: { direction: PageTransitionDirection | null; children: ReactNode }) {
  // Keep the freshly mounted route hidden for one painted frame so the animation
  // starts on time even on slower mobile browsers.
  const [phase, setPhase] = useState<PageTransitionPhase>(direction ? 'pending' : 'idle');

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
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const state = useRef<{ pathname: string | null; direction: PageTransitionDirection | null }>({
    pathname: null,
    direction: null,
  });

  if (state.current.pathname !== pathname) {
    const direction =
      state.current.pathname === null ? null : getPageTransitionDirection(state.current.pathname, pathname);
    state.current = { pathname, direction };
  }

  const direction = state.current.direction;
  return (
    <TransitionFrame key={pathname} direction={direction}>
      {children}
    </TransitionFrame>
  );
}
