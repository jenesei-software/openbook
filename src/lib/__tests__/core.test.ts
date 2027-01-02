import { describe, expect, it } from 'vitest';
import { applyAppearance, DEFAULT_APPEARANCE, PRIMARY_COLOR_HEX } from '../app/theme';
import { getFolderTransitionDirection, getPageTransitionDirection } from '../app/transition-direction';
import type { DownloadRow, ItemRow, ProgressRow } from '../data/db';
import { sanitizeFileName } from '../data/downloads';
import { deviceStatusOf, formatBytes, isFinished, isOnDevice, isReading, readPercent } from '../data/status';
import { detectLocale, normalizeLocale } from '../i18n/detect-locale';
import { buildQuery, normalizeServerUrl, PROGRESS_SCALE_TICKS, serverVersionOf } from '../jellyfin/client';
import { type BaseItem, extensionFor, formatOf, itemAuthors } from '../jellyfin/types';

function item(overrides: Partial<ItemRow> = {}): ItemRow {
  return {
    id: 'book-1',
    name: 'Book',
    sortName: 'book',
    authors: [],
    overview: '',
    year: null,
    genres: [],
    format: 'epub',
    language: null,
    container: '',
    path: '',
    size: 0,
    etag: 'v1',
    imageTag: null,
    backdropTag: null,
    dateCreated: '',
    parentId: null,
    isFavorite: false,
    played: false,
    serverPercent: 0,
    serverTicks: 0,
    lastPlayedDate: null,
    seriesName: null,
    indexNumber: null,
    updatedAt: 0,
    ...overrides,
  };
}

function download(overrides: Partial<DownloadRow> = {}): DownloadRow {
  return {
    itemId: 'book-1',
    format: 'epub',
    fileName: 'book-1.epub',
    size: 100,
    bytes: 100,
    progress: 1,
    etag: 'v1',
    mediaSourceId: null,
    downloadedAt: 1,
    status: 'done',
    error: null,
    checkedAt: 1,
    ...overrides,
  };
}

function progress(overrides: Partial<ProgressRow> = {}): ProgressRow {
  return {
    itemId: 'book-1',
    percent: 0.4,
    location: 'epubcfi(/6/2!/4/2)',
    page: null,
    pageCount: null,
    chapter: null,
    updatedAt: 1,
    syncedAt: 1,
    ...overrides,
  };
}

describe('Jellyfin URL normalisation', () => {
  it('adds a scheme and trims slashes', () => {
    expect(normalizeServerUrl('jellyfin.home.lan:8096/')).toBe('http://jellyfin.home.lan:8096');
  });

  it('strips the web client suffix', () => {
    expect(normalizeServerUrl('https://media.example.com/web/index.html#/home')).toBe('https://media.example.com');
    expect(normalizeServerUrl('https://media.example.com/jellyfin/web/')).toBe('https://media.example.com/jellyfin');
  });

  it('keeps https URLs intact', () => {
    expect(normalizeServerUrl(' https://media.example.com/ ')).toBe('https://media.example.com');
  });

  it('rejects empty input', () => {
    expect(() => normalizeServerUrl('   ')).toThrow();
  });
});

describe('formats', () => {
  it('detects formats from container, path and media sources', () => {
    expect(formatOf({ Container: 'epub' })).toBe('epub');
    expect(formatOf({ Path: '/books/Comic.CBZ' })).toBe('cbz');
    expect(formatOf({ MediaSources: [{ Container: 'rar', Path: '/books/a.cbr' }] })).toBe('cbr');
    expect(formatOf({ Path: '/books/scan.pdf' })).toBe('pdf');
    expect(formatOf({ Path: '/books/book.mobi' })).toBe('mobi');
    expect(formatOf({ Path: '/books/book.azw3' })).toBe('azw3');
    expect(formatOf({ Path: '/books/book.fb2' })).toBe('fb2');
    expect(formatOf({ Path: '/books/readme.txt' })).toBe('unknown');
  });

  it('derives file extensions from the item path', () => {
    expect(extensionFor('epub', { path: '/x/book.epub' })).toBe('epub');
    expect(extensionFor('cbz', { path: '/x/My Comic.CBZ' })).toBe('cbz');
    expect(extensionFor('pdf', {})).toBe('pdf');
    expect(extensionFor('unknown', { path: '/x/weird.7z' })).toBe('7z');
  });

  it('extracts authors from people', () => {
    expect(
      itemAuthors({
        People: [
          { Name: 'Jane Austen', Type: 'Author' },
          { Name: 'An Illustrator', Type: 'Illustrator' },
          { Name: 'Unknown Type' },
        ],
      }),
    ).toEqual(['Jane Austen', 'Unknown Type']);
  });

  it('builds a stable server version fingerprint', () => {
    const base = { Id: '1', Name: 'x' } as BaseItem;
    expect(serverVersionOf({ ETag: 'abc', Size: 10 }, base)).toBe('abc');
    expect(serverVersionOf({ Size: 10, DateModified: '2026-01-01', Path: '/a.epub' }, base)).toBe(
      '10|2026-01-01|/a.epub',
    );
    expect(serverVersionOf(undefined, { ...base, Path: '/b.epub' })).toBe('||/b.epub');
  });
});

describe('query builder', () => {
  it('skips empty values and joins arrays', () => {
    expect(buildQuery({ a: 1, b: undefined, c: '', d: ['x', 'y'], e: false })).toBe('?a=1&d=x%2Cy&e=false');
  });
});

describe('device status', () => {
  it('classifies downloads', () => {
    expect(deviceStatusOf(undefined, item())).toBe('notDownloaded');
    expect(deviceStatusOf(download(), item())).toBe('available');
    expect(deviceStatusOf(download({ etag: 'v1' }), item({ etag: 'v2' }))).toBe('outdated');
    expect(deviceStatusOf(download({ status: 'missing' }), item())).toBe('missing');
    expect(deviceStatusOf(download({ status: 'downloading' }), item())).toBe('downloading');
    expect(deviceStatusOf(download({ status: 'error' }), item())).toBe('error');
    expect(isOnDevice('available')).toBe(true);
    expect(isOnDevice('outdated')).toBe(true);
    expect(isOnDevice('missing')).toBe(false);
  });

  it('computes reading percent from local progress, then server state', () => {
    expect(readPercent(progress({ percent: 0.4 }), item({ serverPercent: 0.1 }))).toBeCloseTo(0.4);
    expect(readPercent(undefined, item({ serverPercent: 0.2 }))).toBeCloseTo(0.2);
    expect(readPercent(undefined, item({ played: true }))).toBe(1);
    expect(readPercent(progress({ percent: 0.5 }), item({ played: true }))).toBe(1);
    expect(isReading(readPercent(progress({ percent: 0.5 }), item({ played: true })))).toBe(false);
    expect(readPercent(undefined, undefined)).toBe(0);
    expect(isReading(0.4)).toBe(true);
    expect(isReading(0)).toBe(false);
    expect(isReading(1)).toBe(false);
    expect(isFinished(0.996)).toBe(true);
    expect(isFinished(0.5)).toBe(false);
  });
});

describe('formatting helpers', () => {
  it('formats byte sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(15 * 1024 * 1024)).toBe('15 MB');
  });

  it('sanitises file names', () => {
    expect(sanitizeFileName('Jane Austen: Emma / Volume 1?')).toBe('Jane Austen Emma Volume 1');
    expect(sanitizeFileName('   ')).toBe('book');
  });

  it('scales Jellyfin progress ticks', () => {
    expect(PROGRESS_SCALE_TICKS).toBe(10_000_000);
  });
});

describe('page transition direction', () => {
  it('slides forward into details and back out of them', () => {
    expect(getPageTransitionDirection('/collections', '/collection/col-1')).toBe('forward');
    expect(getPageTransitionDirection('/collection/col-1', '/collections')).toBe('back');
    expect(getPageTransitionDirection('/', '/collection/col-1')).toBe('forward');
    expect(getPageTransitionDirection('/collection/col-1', '/')).toBe('back');
    expect(getPageTransitionDirection('/collection/col-1', '/book/epub-1')).toBe('forward');
    expect(getPageTransitionDirection('/book/epub-1', '/collection/col-1')).toBe('back');
    expect(getPageTransitionDirection('/library', '/book/epub-1')).toBe('forward');
    expect(getPageTransitionDirection('/book/epub-1', '/library')).toBe('back');
  });

  it('uses the up transition for top-level tab switches', () => {
    expect(getPageTransitionDirection('/', '/library')).toBe('up');
    expect(getPageTransitionDirection('/library', '/collections')).toBe('up');
    expect(getPageTransitionDirection('/collections', '/downloads')).toBe('up');
  });

  it('follows library folder tree depth for the grid animation', () => {
    const parents: Record<string, string | null> = { root: null, sub: 'root', nested: 'sub', other: 'root' };
    const parentOf = (id: string) => parents[id] ?? null;
    expect(getFolderTransitionDirection(null, 'root', parentOf)).toBe('forward');
    expect(getFolderTransitionDirection('root', 'sub', parentOf)).toBe('forward');
    expect(getFolderTransitionDirection('sub', 'nested', parentOf)).toBe('forward');
    expect(getFolderTransitionDirection('nested', 'sub', parentOf)).toBe('back');
    expect(getFolderTransitionDirection('sub', 'root', parentOf)).toBe('back');
    expect(getFolderTransitionDirection('root', null, parentOf)).toBe('back');
    expect(getFolderTransitionDirection('sub', 'sub', parentOf)).toBeNull();
    expect(getFolderTransitionDirection('sub', 'other', parentOf)).toBeNull();
  });
});

describe('locale detection', () => {
  it('picks the first supported browser language and falls back to Russian', () => {
    expect(detectLocale(['en-US', 'ru-RU'])).toBe('en-US');
    expect(detectLocale(['de-DE', 'ru-RU'])).toBe('de-DE');
    expect(detectLocale(['en_GB'])).toBe('en-US');
    expect(detectLocale(['fr-FR', 'es-ES'])).toBe('es-ES');
    expect(detectLocale(['fr-FR'])).toBe('ru-RU');
    expect(detectLocale([])).toBe('ru-RU');
    expect(detectLocale(undefined)).toBe('ru-RU');
  });

  it('normalizes legacy locale codes and region/script aliases', () => {
    expect(normalizeLocale('ru')).toBe('ru-RU');
    expect(normalizeLocale('en')).toBe('en-US');
    expect(normalizeLocale('ru-ru')).toBe('ru-RU');
    expect(normalizeLocale('en_GB')).toBe('en-US');
    expect(normalizeLocale('de-DE')).toBe('de-DE');
    expect(normalizeLocale('es-MX')).toBe('es-ES');
    expect(normalizeLocale('pt-PT')).toBe('pt-BR');
    expect(normalizeLocale('zh-CN')).toBe('zh-Hans-CN');
    expect(normalizeLocale('zh-Hans')).toBe('zh-Hans-CN');
    expect(normalizeLocale('hi')).toBe('hi-IN');
    expect(normalizeLocale('nb-NO')).toBeNull();
  });
});

describe('appearance', () => {
  it('defaults to the classic preset with a blue accent', () => {
    expect(DEFAULT_APPEARANCE.themePreset).toBe('classic');
    expect(DEFAULT_APPEARANCE.primaryColor).toBe('blue');
  });

  it('defines all palettes and applies selected values to the document', () => {
    expect(Object.keys(PRIMARY_COLOR_HEX)).toHaveLength(12);
    const style = new Map<string, string>();
    const classes = new Set<string>();
    const previousDocument = (globalThis as any).document;
    (globalThis as any).document = {
      documentElement: {
        dataset: {},
        classList: { toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)) },
        style: { setProperty: (name: string, value: string) => style.set(name, value), colorScheme: '' },
      },
    };
    try {
      applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'dark', primaryColor: 'teal', themePreset: 'cool' });
      expect(style.get('--accent')).toBe(PRIMARY_COLOR_HEX.teal);
      expect(classes.has('dark')).toBe(true);
      expect(style.get('--radius')).toBe('0.25rem');
    } finally {
      (globalThis as any).document = previousDocument;
    }
  });
});
