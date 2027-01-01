import { useEffect, useState } from 'react';
import type { MessageKey } from './messages';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedThisSession = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function isStandaloneNow(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true;
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedThisSession = true;
    notify();
  });
  const media = window.matchMedia?.('(display-mode: standalone)');
  media?.addEventListener?.('change', notify);
}

export function usePwaInstallState(): { canPrompt: boolean; installed: boolean } {
  const [state, setState] = useState(() => ({
    canPrompt: deferredPrompt !== null,
    installed: installedThisSession || isStandaloneNow(),
  }));
  useEffect(() => {
    const update = () =>
      setState({
        canPrompt: deferredPrompt !== null,
        installed: installedThisSession || isStandaloneNow(),
      });
    update();
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);
  return state;
}

export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const prompt = deferredPrompt;
  if (!prompt) return 'unavailable';
  deferredPrompt = null;
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    notify();
    return choice.outcome;
  } catch {
    notify();
    return 'unavailable';
  }
}

export function installHintKey(): MessageKey {
  if (typeof navigator === 'undefined') return 'settings.installBrowser';
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return 'settings.installIos';
  if (/Android/i.test(ua)) return 'settings.installAndroid';
  if (/Windows|Macintosh|Linux/i.test(ua)) return 'settings.installDesktop';
  return 'settings.installBrowser';
}
