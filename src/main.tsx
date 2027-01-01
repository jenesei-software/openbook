import './styles.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { ModalsProvider } from './components/ui/modals';
import { Notifications } from './components/ui/notifications';
import { AuthProvider } from './lib/app/auth';
import { installStaleChunkReload } from './lib/app/chunk-reload';
import { useSettingsStore } from './lib/app/settings';
import { applyAppearance, watchAppearanceTheme } from './lib/app/theme';
import { initDb, setDb } from './lib/data/db';
import { I18nProvider } from './lib/i18n/i18n';
import { router } from './router';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

function AppProviders() {
  const { appearance } = useSettingsStore();

  useEffect(() => {
    applyAppearance(appearance);
    return watchAppearanceTheme(appearance.theme, () => applyAppearance(appearance));
  }, [appearance]);

  return (
    <ModalsProvider>
      <Notifications />
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </ModalsProvider>
  );
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!import.meta.env.PROD) {
    // In development a worker from this origin (including one left over from another
    // local app) can pin stale modules and break HMR. Remove it and its caches.
    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
      .catch(() => undefined);
    if (typeof caches !== 'undefined') {
      void caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key.startsWith('openbook-shell-') || key.startsWith('sw-'))
              .map((key) => caches.delete(key)),
          ),
        )
        .catch(() => undefined);
    }
    return;
  }
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL;
    void navigator.serviceWorker
      .register(`${base}sw.js`, { scope: base, updateViaCache: 'none' })
      .then((registration) => registration.update())
      .catch(() => undefined);
  });
}

async function boot() {
  installStaleChunkReload();
  registerServiceWorker();
  const db = await initDb();
  setDb(db);
  createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <AppProviders />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

void boot();
