export interface ImageTags {
  Primary?: string;
  Backdrop?: string;
  [key: string]: string | undefined;
}

export interface MediaSourceInfo {
  Id?: string;
  Name?: string;
  Path?: string;
  Container?: string;
  Size?: number;
  ETag?: string;
  DateModified?: string;
  MediaStreams?: Array<{ Type?: string; Codec?: string; Width?: number; Height?: number }>;
}

export interface BaseItem {
  Id: string;
  Name: string;
  SortName?: string;
  Type?: string;
  Container?: string;
  Path?: string;
  Overview?: string;
  ProductionYear?: number;
  PremiereDate?: string;
  DateCreated?: string;
  Genres?: string[];
  Tags?: string[];
  People?: Array<{ Name?: string; Type?: string; Role?: string }>;
  Studios?: Array<{ Name?: string }>;
  MediaSources?: MediaSourceInfo[];
  ImageTags?: ImageTags;
  BackdropImageTags?: string[];
  UserData?: UserItemData;
  RunTimeTicks?: number;
  SeriesName?: string;
  Language?: string;
  PreferredMetadataLanguage?: string;
  ParentId?: string;
  IsFolder?: boolean;
  ChildCount?: number;
  CollectionType?: string;
  IndexNumber?: number;
  ParentIndexNumber?: number;
  ProviderIds?: Record<string, string>;
}

export interface UserItemData {
  PlaybackPositionTicks?: number;
  PlayCount?: number;
  IsFavorite?: boolean;
  LastPlayedDate?: string;
  Played?: boolean;
  PlayedPercentage?: number;
  UnplayedItemCount?: number;
}

export interface ItemsResponse<T = BaseItem> {
  Items?: T[];
  TotalRecordCount?: number;
  StartIndex?: number;
}

export interface PublicSystemInfo {
  Id?: string;
  ServerName?: string;
  Version?: string;
  ProductName?: string;
}

export interface AuthenticationResult {
  AccessToken?: string;
  ServerId?: string;
  SessionInfo?: unknown;
  User?: {
    Id?: string;
    Name?: string;
    PrimaryImageTag?: string;
  };
}

export interface QuickConnectResult {
  Authenticated?: boolean;
  Secret?: string;
  Code?: string;
  DeviceId?: string;
  DeviceName?: string;
  AppName?: string;
  AppVersion?: string;
  DateAdded?: string;
}

export interface UserDto {
  Id?: string;
  Name?: string;
  PrimaryImageTag?: string;
}

export interface DisplayPreferences {
  Id?: string;
  ViewType?: string;
  SortBy?: string;
  SortOrder?: string;
  RememberIndexing?: boolean;
  RememberSorting?: boolean;
  ShowBackdrop?: boolean;
  ScrollDirection?: string;
  CustomPrefs?: Record<string, string>;
  [key: string]: unknown;
}

export type BookFormat = 'epub' | 'pdf' | 'cbz' | 'cbr' | 'fb2' | 'mobi' | 'azw3' | 'unknown';

export function formatOf(item: Pick<BaseItem, 'Container' | 'Path' | 'MediaSources'>): BookFormat {
  const source = item.MediaSources?.[0];
  const raw = (source?.Container || item.Container || source?.Path || item.Path || '').toLowerCase();
  const ext = raw.includes('.') ? raw.split('.').pop() || '' : raw;
  const container = (item.Container || source?.Container || '').toLowerCase();
  const value = ext || container;
  if (value.includes('epub')) return 'epub';
  if (value.includes('pdf')) return 'pdf';
  if (value.includes('cbz') || value === 'zip') return 'cbz';
  if (value.includes('cbr') || value === 'rar') return 'cbr';
  if (value.includes('fb2')) return 'fb2';
  if (value.includes('mobi')) return 'mobi';
  if (value.includes('azw3') || value.includes('kf8')) return 'azw3';
  return 'unknown';
}

export function extensionFor(
  format: BookFormat,
  item: { Container?: string; Path?: string; path?: string; container?: string },
): string {
  const fromPath = (item.Path ?? item.path ?? item.Container ?? item.container)?.split('.').pop()?.toLowerCase();
  if (format === ('comic' as never)) return 'cbz';
  if (fromPath && fromPath.length <= 5 && /^[a-z0-9]+$/.test(fromPath)) return fromPath;
  switch (format) {
    case 'epub':
      return 'epub';
    case 'pdf':
      return 'pdf';
    case 'cbz':
      return 'cbz';
    case 'cbr':
      return 'cbr';
    case 'fb2':
      return 'fb2';
    case 'mobi':
      return 'mobi';
    case 'azw3':
      return 'azw3';
    default:
      return 'bin';
  }
}

export function itemAuthors(item: Pick<BaseItem, 'People'>): string[] {
  return (item.People ?? [])
    .filter((person) => !person.Type || person.Type === 'Author')
    .map((person) => person.Name ?? '')
    .filter(Boolean);
}
