import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { clearBookSourceCache } from '../data/book-source';
import { getDb, wipeJellyfinData } from '../data/db';
import { ensureDefaultLocalBook } from '../data/default-book';
import { checkDownloadsIntegrity } from '../data/downloads';
import { deleteBookFile, listBookFiles } from '../data/opfs';
import { flushQueue, lastLibrarySync, syncLibrary } from '../data/sync';
import * as jf from '../jellyfin/client';

const LOCAL_MODE_KEY = 'openbook_local_mode';

function readLocalMode(): boolean {
  try {
    return window.localStorage.getItem(LOCAL_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeLocalMode(value: boolean): void {
  try {
    if (value) window.localStorage.setItem(LOCAL_MODE_KEY, '1');
    else window.localStorage.removeItem(LOCAL_MODE_KEY);
  } catch {
    // Storage can be unavailable in private modes.
  }
}

interface AuthContextValue {
  session: jf.Session | null;
  localMode: boolean;
  online: boolean;
  syncing: boolean;
  initialized: boolean;
  syncError: string | null;
  lastSyncAt: number;
  enterLocalMode: () => void;
  signInWithPassword: (serverInput: string, username: string, password: string) => Promise<void>;
  quickConnectStart: (serverInput: string) => Promise<{ serverUrl: string; secret: string; code: string }>;
  quickConnectPoll: (serverUrl: string, secret: string) => Promise<'waiting' | 'authenticated' | 'expired'>;
  signOut: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function useOnlineState(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<jf.Session | null>(() => jf.readSession());
  const [localMode, setLocalMode] = useState<boolean>(() => readLocalMode());
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const online = useOnlineState();
  const [syncing, setSyncing] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<number>(() => lastLibrarySync());

  const refreshLibrary = useCallback(async () => {
    const active = sessionRef.current;
    if (!active) return;
    setSyncing(true);
    try {
      await syncLibrary(active);
      setLastSyncAt(lastLibrarySync());
      setSyncError(null);
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : String(error));
    } finally {
      setSyncing(false);
      setInitialized(true);
    }
  }, []);

  const signInWithPassword = useCallback(async (serverInput: string, username: string, password: string) => {
    const serverUrl = jf.normalizeServerUrl(serverInput);
    const deviceId = jf.createDeviceId();
    const next = await jf.signInWithPassword(serverUrl, deviceId, username.trim(), password);
    jf.writeSession(next);
    writeLocalMode(false);
    setLocalMode(false);
    setSession(next);
  }, []);

  const enterLocalMode = useCallback(() => {
    writeLocalMode(true);
    setLocalMode(true);
    setInitialized(true);
    setSyncing(false);
    setSyncError(null);
  }, []);

  const quickConnectStart = useCallback(async (serverInput: string) => {
    const serverUrl = jf.normalizeServerUrl(serverInput);
    const deviceId = jf.createDeviceId();
    const enabled = await jf.quickConnectEnabled(serverUrl, deviceId);
    if (!enabled) throw new jf.JellyfinError('Quick Connect is not enabled on this server.');
    const result = await jf.quickConnectInitiate(serverUrl, deviceId);
    if (!result.Secret || !result.Code) throw new jf.JellyfinError('The server did not start Quick Connect.');
    return { serverUrl, secret: result.Secret, code: result.Code };
  }, []);

  const quickConnectPoll = useCallback(async (serverUrl: string, secret: string) => {
    const deviceId = jf.createDeviceId();
    const state = await jf.quickConnectPoll(serverUrl, deviceId, secret);
    if (!state.Authenticated) return 'waiting';
    const next = await jf.authenticateWithQuickConnect(serverUrl, deviceId, secret);
    jf.writeSession(next);
    writeLocalMode(false);
    setLocalMode(false);
    setSession(next);
    return 'authenticated';
  }, []);

  const signOut = useCallback(async () => {
    const active = sessionRef.current;
    if (active) {
      try {
        await jf.logout(active);
      } catch {
        // Best-effort server-side logout.
      }
      jf.writeSession(null);
      clearBookSourceCache();
      const db = getDb();
      await wipeJellyfinData(db);
      const files = await listBookFiles();
      for (const name of files.keys()) await deleteBookFile(name);
      setSession(null);
      setInitialized(false);
      setSyncError(null);
      setLastSyncAt(0);
      return;
    }
    writeLocalMode(false);
    setLocalMode(false);
    setInitialized(false);
    setSyncError(null);
  }, []);

  useEffect(() => {
    if (!session && localMode) {
      setInitialized(true);
      setSyncing(false);
      setSyncError(null);
    }
  }, [session, localMode]);

  useEffect(() => {
    if (session || !localMode) return;
    void ensureDefaultLocalBook();
  }, [session, localMode]);

  // Sync + queue processor lifecycle.
  useEffect(() => {
    if (!session) return;
    let stopped = false;
    void checkDownloadsIntegrity();

    const runFlush = async () => {
      if (!sessionRef.current) return;
      try {
        await flushQueue(sessionRef.current);
      } catch {
        // Queue retries later.
      }
    };

    (async () => {
      if (!navigator.onLine) {
        setInitialized(true);
        return;
      }
      setSyncing(true);
      try {
        await runFlush();
        if (stopped) return;
        await syncLibrary(session);
        setLastSyncAt(lastLibrarySync());
        setSyncError(null);
      } catch (error) {
        setSyncError(error instanceof Error ? error.message : String(error));
      } finally {
        if (!stopped) {
          setSyncing(false);
          setInitialized(true);
        }
      }
    })();

    const timer = window.setInterval(() => {
      if (navigator.onLine) void runFlush();
    }, 15_000);
    const onOnline = () => {
      void runFlush();
      void refreshLibrary();
    };
    window.addEventListener('online', onOnline);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void runFlush();
        void checkDownloadsIntegrity();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [session?.token, refreshLibrary]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      localMode,
      online,
      syncing,
      initialized,
      syncError,
      lastSyncAt,
      enterLocalMode,
      signInWithPassword,
      quickConnectStart,
      quickConnectPoll,
      signOut,
      refreshLibrary,
    }),
    [
      session,
      localMode,
      online,
      syncing,
      initialized,
      syncError,
      lastSyncAt,
      enterLocalMode,
      signInWithPassword,
      quickConnectStart,
      quickConnectPoll,
      signOut,
      refreshLibrary,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
