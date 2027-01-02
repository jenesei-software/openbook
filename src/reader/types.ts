import type { ReaderSettings, ReaderThemeColors } from '../lib/app/settings';
import type { AnnotationRow } from '../lib/data/db';

export function isReflowableFormat(format: string): boolean {
  return format === 'epub' || format === 'fb2' || format === 'mobi' || format === 'azw3';
}

export interface ReaderLocation {
  percent: number;
  location: string;
  chapter: string | null;
  tocLocation?: string | null;
  page: number | null;
  pageCount: number | null;
}

export interface TocItem {
  label: string;
  location: string;
  depth: number;
  page?: number | null;
}

export interface SearchHit {
  location: string;
  chapter: string | null;
  page?: number | null;
  before: string;
  match: string;
  after: string;
}

export interface ReaderSelection {
  text: string;
  location: string;
}

export interface ReaderViewHandle {
  next(): void;
  prev(): void;
  goTo(location: string): void;
  goToPercent(percent: number): void;
  search(query: string, token: number): void;
  cancelSearch(): void;
  clearSelection(): void;
  zoomIn(): void;
  zoomOut(): void;
  addHighlight(id: string, location: string, color: string): void;
  removeHighlight(location: string): void;
}

export interface ReaderViewProps {
  data: ArrayBuffer;
  settings: ReaderSettings;
  theme: ReaderThemeColors;
  initialLocation?: string | null;
  initialPercent?: number;
  annotations?: AnnotationRow[];
  chromeVisible?: boolean;
  onReady?: () => void;
  onLocation: (location: ReaderLocation) => void;
  onToc: (items: TocItem[]) => void;
  onSelection?: (selection: ReaderSelection | null) => void;
  onSearchResults?: (token: number, hits: SearchHit[], done: boolean) => void;
  onError?: (message: string) => void;
  onToggleChrome?: () => void;
}
