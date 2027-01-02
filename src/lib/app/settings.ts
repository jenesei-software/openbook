import { useLiveQuery } from '@tanstack/react-db';
import { useCallback, useMemo } from 'react';
import { getDb } from '../data/db';
import { type Appearance, DEFAULT_APPEARANCE } from './theme';

export type ReaderThemeId = 'original' | 'paper' | 'sepia' | 'bold' | 'quiet' | 'night';
export type ReaderFontId = 'publisher' | 'serif' | 'sans' | 'mono';

export interface ReaderSettings {
  theme: ReaderThemeId;
  font: ReaderFontId;
  fontSize: number;
  lineHeight: number;
  margin: number;
  justify: boolean;
  flow: 'paged' | 'scrolled';
  rtl: boolean;
  dim: boolean;
  fit: 'width' | 'page';
  spread: boolean;
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: 'original',
  font: 'publisher',
  fontSize: 100,
  lineHeight: 1.55,
  margin: 28,
  justify: false,
  flow: 'paged',
  rtl: false,
  dim: false,
  fit: 'page',
  spread: false,
};

export interface ReaderThemeColors {
  bg: string;
  fg: string;
  accent: string;
  dark: boolean;
  bold?: boolean;
}

export const READER_THEMES: Record<ReaderThemeId, ReaderThemeColors> = {
  original: { bg: '#FBFAF7', fg: '#1B1B19', accent: '#6D4AC4', dark: false },
  paper: { bg: '#F2EBDD', fg: '#33291D', accent: '#8A5A2B', dark: false },
  sepia: { bg: '#F4E4C3', fg: '#43331F', accent: '#9A5B22', dark: false },
  bold: { bg: '#FFFFFF', fg: '#000000', accent: '#1D4ED8', dark: false, bold: true },
  quiet: { bg: '#E9ECE6', fg: '#2B302B', accent: '#4C6B52', dark: false },
  night: { bg: '#121212', fg: '#E6E2D8', accent: '#B69CFF', dark: true },
};

export const READER_FONT_STACKS: Record<ReaderFontId, string | null> = {
  publisher: null,
  serif: "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
};

const APPEARANCE_KEY = 'appearance';
const GRID_KEY = 'gridColumns';
const READER_DEFAULTS_KEY = 'readerDefaults';
const READER_GLOBAL_KEY = 'readerGlobal';
const FOLDERS_KEY = 'preserveFolders';
const AUTO_SAVE_KEY = 'autoSaveBooks';

function parse<T>(value: string | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(value) as object) } as T;
  } catch {
    return fallback;
  }
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  try {
    return JSON.parse(value) === true;
  } catch {
    return fallback;
  }
}

export function readerSettingsKey(itemId: string): string {
  return `reader:${itemId}`;
}

export function getReaderSettingsSync(itemId?: string | null): ReaderSettings {
  const db = getDb();
  const defaults = parse<ReaderSettings>(db.settings.get(READER_DEFAULTS_KEY)?.value, DEFAULT_READER_SETTINGS);
  const global = parseBoolean(db.settings.get(READER_GLOBAL_KEY)?.value, false);
  if (global || !itemId) return defaults;
  const saved = db.settings.get(readerSettingsKey(itemId))?.value;
  if (!saved) return defaults;
  return parse<ReaderSettings>(saved, defaults);
}

export function writeReaderSettings(itemId: string, settings: ReaderSettings): void {
  const db = getDb();
  if (parseBoolean(db.settings.get(READER_GLOBAL_KEY)?.value, false)) {
    writeReaderDefaults(settings);
    return;
  }
  const key = readerSettingsKey(itemId);
  const serialized = JSON.stringify(settings);
  if (db.settings.has(key)) {
    db.settings.update(key, (draft) => {
      draft.value = serialized;
    });
  } else {
    db.settings.insert({ key, value: serialized });
  }
}

export function writeReaderDefaults(settings: ReaderSettings): void {
  const db = getDb();
  const serialized = JSON.stringify(settings);
  if (db.settings.has(READER_DEFAULTS_KEY)) {
    db.settings.update(READER_DEFAULTS_KEY, (draft) => {
      draft.value = serialized;
    });
  } else {
    db.settings.insert({ key: READER_DEFAULTS_KEY, value: serialized });
  }
}

export function useSettingsStore() {
  const collection = getDb().settings;
  const { data } = useLiveQuery((q) => q.from({ setting: collection }));
  const rows = data ?? [];

  const byKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of rows) map.set(row.key, row.value);
    return map;
  }, [rows]);

  const appearance = useMemo(() => parse<Appearance>(byKey.get(APPEARANCE_KEY), DEFAULT_APPEARANCE), [byKey]);
  const gridColumns = useMemo(() => {
    const raw = byKey.get(GRID_KEY);
    if (!raw) return 'auto' as const;
    try {
      const value = JSON.parse(raw) as number | 'auto';
      return value === 'auto' || typeof value === 'number' ? value : ('auto' as const);
    } catch {
      return 'auto' as const;
    }
  }, [byKey]);
  const readerDefaults = useMemo(
    () => parse<ReaderSettings>(byKey.get(READER_DEFAULTS_KEY), DEFAULT_READER_SETTINGS),
    [byKey],
  );
  const readerGlobal = useMemo(() => parseBoolean(byKey.get(READER_GLOBAL_KEY), false), [byKey]);
  const preserveFolders = useMemo(() => {
    const raw = byKey.get(FOLDERS_KEY);
    if (raw === undefined) return true;
    try {
      return JSON.parse(raw) !== false;
    } catch {
      return true;
    }
  }, [byKey]);
  const autoSave = useMemo(() => {
    const raw = byKey.get(AUTO_SAVE_KEY);
    if (raw === undefined) return true;
    try {
      return JSON.parse(raw) !== false;
    } catch {
      return true;
    }
  }, [byKey]);

  const write = useCallback((key: string, value: unknown) => {
    const db = getDb();
    const serialized = JSON.stringify(value);
    if (db.settings.has(key)) {
      db.settings.update(key, (draft) => {
        draft.value = serialized;
      });
    } else {
      db.settings.insert({ key, value: serialized });
    }
  }, []);

  const updateAppearance = useCallback(
    (patch: Partial<Appearance>) => write(APPEARANCE_KEY, { ...appearance, ...patch }),
    [appearance, write],
  );
  const updateGridColumns = useCallback((value: number | 'auto') => write(GRID_KEY, value), [write]);
  const updatePreserveFolders = useCallback((value: boolean) => write(FOLDERS_KEY, value), [write]);
  const updateAutoSave = useCallback((value: boolean) => write(AUTO_SAVE_KEY, value), [write]);
  const updateReaderDefaults = useCallback(
    (patch: Partial<ReaderSettings>) => write(READER_DEFAULTS_KEY, { ...readerDefaults, ...patch }),
    [readerDefaults, write],
  );
  const updateReaderGlobal = useCallback((value: boolean) => write(READER_GLOBAL_KEY, value), [write]);
  const getReaderSettings = useCallback(
    (itemId: string): ReaderSettings => {
      if (readerGlobal) return readerDefaults;
      return parse<ReaderSettings>(byKey.get(readerSettingsKey(itemId)), readerDefaults);
    },
    [byKey, readerDefaults, readerGlobal],
  );
  const setReaderSettings = useCallback(
    (itemId: string, next: ReaderSettings) => {
      if (readerGlobal) write(READER_DEFAULTS_KEY, next);
      else write(readerSettingsKey(itemId), next);
    },
    [readerGlobal, write],
  );

  return {
    appearance,
    autoSave,
    gridColumns,
    preserveFolders,
    readerDefaults,
    readerGlobal,
    updateAppearance,
    updateAutoSave,
    updateGridColumns,
    updatePreserveFolders,
    updateReaderDefaults,
    updateReaderGlobal,
    getReaderSettings,
    setReaderSettings,
  };
}
