import type {
  AuthenticationResult,
  BaseItem,
  DisplayPreferences,
  ItemsResponse,
  MediaSourceInfo,
  PublicSystemInfo,
  QuickConnectResult,
  UserDto,
} from './types';

export const CLIENT_NAME = 'OpenBook';
export const CLIENT_VERSION = '1.0.0';
export const PROGRESS_SCALE_TICKS = 10_000_000;
export const PREFS_CLIENT = 'openbook';

export class JellyfinError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'JellyfinError';
  }
}

function pageIsSecure(): boolean {
  return typeof window !== 'undefined' && window.location.protocol === 'https:';
}

export function normalizeServerUrl(input: string): string {
  let url = input.trim();
  if (!url) throw new JellyfinError('Enter a server address.');
  if (!/^https?:\/\//i.test(url)) url = `${pageIsSecure() ? 'https' : 'http'}://${url}`;
  url = url.replace(/\/+$/, '');
  url = url.replace(/\/web(\/index\.html)?(#.*)?$/i, '');
  if (pageIsSecure() && /^http:\/\//i.test(url)) {
    throw new JellyfinError(
      "This page is served over HTTPS, so your browser blocks servers on plain http://. Use your server's https:// address.",
    );
  }
  return url;
}

export interface Session {
  serverUrl: string;
  serverId?: string;
  token: string;
  userId: string;
  userName: string;
  serverName?: string;
  deviceId: string;
}

const SESSION_KEY = 'openbook_session';

export function readSession(): Session | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    if (!parsed?.serverUrl || !parsed?.token || !parsed?.userId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSession(session: Session | null): void {
  try {
    if (session) window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Storage can be unavailable in private modes.
  }
}

function getDeviceId(): string {
  const key = 'openbook_device_id';
  let id = window.localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    window.localStorage.setItem(key, id);
  }
  return id;
}

export function createDeviceId(): string {
  return getDeviceId();
}

export function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Browser';
}

export function authHeader(deviceId: string, token?: string): string {
  const parts = [
    `Client="${CLIENT_NAME}"`,
    `Device="${deviceName().replace(/"/g, '')}"`,
    `DeviceId="${deviceId}"`,
    `Version="${CLIENT_VERSION}"`,
  ];
  if (token) parts.push(`Token="${token}"`);
  return `MediaBrowser ${parts.join(', ')}`;
}

type Query = Record<string, string | number | boolean | string[] | undefined | null>;

export function buildQuery(params: Query): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.append(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

async function request<T>(
  base: { serverUrl: string; deviceId: string; token?: string },
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = 'GET', query, body, signal, timeoutMs = 20_000 } = options;
  const url = `${base.serverUrl}${path}${buildQuery(query ?? {})}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });

  try {
    const response = await fetch(url, {
      method,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        Authorization: authHeader(base.deviceId, base.token),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      throw new JellyfinError(
        response.status === 401 ? 'Your session expired. Sign in again.' : `Server returned ${response.status}.`,
        response.status,
      );
    }
    if (response.status === 204) return undefined as T;

    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  } catch (error) {
    if (error instanceof JellyfinError) throw error;
    if ((error as Error)?.name === 'AbortError') {
      throw new JellyfinError("Couldn't reach the server — it timed out.");
    }
    throw new JellyfinError(
      "Couldn't reach the server. Check the address and that you're on the same network.",
      undefined,
      error,
    );
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------ Unauthenticated ------------------------------ */

export function probeServer(serverUrl: string, deviceId: string) {
  return request<PublicSystemInfo>({ serverUrl, deviceId }, '/System/Info/Public', { timeoutMs: 10_000 });
}

export async function signInWithPassword(
  serverUrl: string,
  deviceId: string,
  username: string,
  password: string,
): Promise<Session> {
  const response = await request<AuthenticationResult>({ serverUrl, deviceId }, '/Users/AuthenticateByName', {
    method: 'POST',
    body: { Username: username, Pw: password },
  });
  if (!response.AccessToken || !response.User?.Id) throw new JellyfinError('The server did not return a session.');
  let serverName: string | undefined;
  try {
    serverName = (await probeServer(serverUrl, deviceId)).ServerName;
  } catch {
    // Optional metadata only.
  }
  return {
    serverUrl,
    serverId: response.ServerId,
    token: response.AccessToken,
    userId: response.User.Id,
    userName: response.User.Name ?? username,
    serverName,
    deviceId,
  };
}

export function quickConnectEnabled(serverUrl: string, deviceId: string) {
  return request<boolean>({ serverUrl, deviceId }, '/QuickConnect/Enabled', { timeoutMs: 8_000 });
}

export function quickConnectInitiate(serverUrl: string, deviceId: string) {
  return request<QuickConnectResult>({ serverUrl, deviceId }, '/QuickConnect/Initiate', { method: 'POST' });
}

export function quickConnectPoll(serverUrl: string, deviceId: string, secret: string) {
  return request<QuickConnectResult>({ serverUrl, deviceId }, '/QuickConnect/Connect', {
    query: { secret },
    timeoutMs: 8_000,
  });
}

export async function authenticateWithQuickConnect(
  serverUrl: string,
  deviceId: string,
  secret: string,
): Promise<Session> {
  const response = await request<AuthenticationResult>({ serverUrl, deviceId }, '/Users/AuthenticateWithQuickConnect', {
    method: 'POST',
    body: { Secret: secret },
  });
  if (!response.AccessToken || !response.User?.Id) throw new JellyfinError('Quick Connect did not return a session.');
  let serverName: string | undefined;
  try {
    serverName = (await probeServer(serverUrl, deviceId)).ServerName;
  } catch {
    // Optional metadata only.
  }
  return {
    serverUrl,
    serverId: response.ServerId,
    token: response.AccessToken,
    userId: response.User.Id,
    userName: response.User.Name ?? '',
    serverName,
    deviceId,
  };
}

/* ------------------------------- Authenticated ------------------------------- */

const ITEM_FIELDS = [
  'ParentId',
  'Overview',
  'Path',
  'Genres',
  'Tags',
  'SortName',
  'DateCreated',
  'ParentId',
  'People',
  'Studios',
  'MediaSources',
  'ProviderIds',
];

export interface ItemQuery {
  parentId?: string;
  searchTerm?: string;
  sortBy?: string;
  sortOrder?: 'Ascending' | 'Descending';
  limit?: number;
  startIndex?: number;
  includeItemTypes?: string[];
  ids?: string[];
}

export function getBooks(session: Session, query: ItemQuery = {}, signal?: AbortSignal) {
  return request<ItemsResponse>(session, '/Items', {
    signal,
    query: {
      userId: session.userId,
      recursive: true,
      includeItemTypes: query.includeItemTypes ?? ['Book'],
      fields: ITEM_FIELDS,
      enableUserData: true,
      enableImageTypes: ['Primary', 'Backdrop'],
      imageTypeLimit: 1,
      enableTotalRecordCount: true,
      sortBy: query.sortBy ?? 'SortName',
      sortOrder: query.sortOrder ?? 'Ascending',
      parentId: query.parentId,
      searchTerm: query.searchTerm,
      limit: query.limit,
      startIndex: query.startIndex,
      ids: query.ids,
    },
  });
}

export async function getAllBooks(session: Session, signal?: AbortSignal): Promise<BaseItem[]> {
  const pageSize = 500;
  const all: BaseItem[] = [];
  let startIndex = 0;
  for (let guard = 0; guard < 200; guard++) {
    const response = await getBooks(session, { limit: pageSize, startIndex }, signal);
    const items = response.Items ?? [];
    all.push(...items);
    startIndex += items.length;
    const total = response.TotalRecordCount ?? all.length;
    if (items.length === 0 || startIndex >= total) break;
  }
  return all;
}

export function getItem(session: Session, itemId: string, signal?: AbortSignal) {
  return getBooks(session, { ids: [itemId], includeItemTypes: [] }, signal).then((res) => {
    const item = res.Items?.[0];
    if (!item) throw new JellyfinError('That book is no longer in your library.');
    return item;
  });
}

export function getItemDetails(session: Session, itemId: string, signal?: AbortSignal) {
  return request<BaseItem>(session, `/Items/${itemId}`, {
    query: { userId: session.userId },
    signal,
    timeoutMs: 12_000,
  });
}

export function getItemPlaybackInfo(session: Session, itemId: string, signal?: AbortSignal) {
  return request<{ MediaSources?: MediaSourceInfo[] }>(session, `/Items/${itemId}/PlaybackInfo`, {
    query: { userId: session.userId },
    signal,
    timeoutMs: 12_000,
  });
}

/** Read the file size from the download response headers without keeping the body. */
async function probeSizeFromDownload(session: Session, itemId: string, signal?: AbortSignal): Promise<number | null> {
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  signal?.addEventListener('abort', forwardAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    // "bytes=0-" asks for the whole file as a single range; the response still carries the
    // full Content-Length (a CORS-safelisted header), and we cancel the body right away.
    const response = await fetch(downloadUrl(session, itemId), {
      headers: { ...authHeaders(session), Range: 'bytes=0-' },
      signal: controller.signal,
    });
    let size: number | null = null;
    const contentRange = response.headers.get('Content-Range');
    if (contentRange) {
      const total = Number(contentRange.split('/').pop()?.trim());
      if (Number.isFinite(total) && total > 0) size = total;
    }
    if (size === null && response.ok) {
      const length = Number(response.headers.get('Content-Length') ?? '');
      if (Number.isFinite(length) && length > 0) size = length;
    }
    try {
      await response.body?.cancel();
    } catch {
      // Body may already be closed.
    }
    return size;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

/** Library listings sometimes omit MediaSources; ask the item endpoints for size/path as a fallback. */
export async function probeItemFileInfo(
  session: Session,
  itemId: string,
  signal?: AbortSignal,
): Promise<{ size: number | null; path: string | null }> {
  let size: number | null = null;
  let path: string | null = null;
  const take = (source?: MediaSourceInfo, fallbackPath?: string) => {
    if (source?.Size && Number.isFinite(source.Size) && source.Size > 0) size = source.Size;
    const nextPath = source?.Path || fallbackPath;
    if (!path && nextPath) path = nextPath;
  };
  try {
    const details = await getItemDetails(session, itemId, signal);
    take(primarySource(details), details.Path);
  } catch {
    // Fall through to playback info.
  }
  if ((size === null || !path) && !signal?.aborted) {
    try {
      const info = await getItemPlaybackInfo(session, itemId, signal);
      take(info.MediaSources?.[0]);
    } catch {
      // Fall through to the download headers.
    }
  }
  if (size === null && !signal?.aborted) {
    size = await probeSizeFromDownload(session, itemId, signal);
  }
  return { size, path };
}

export function getUserViews(session: Session, signal?: AbortSignal) {
  return request<ItemsResponse>(session, '/UserViews', { query: { userId: session.userId }, signal }).then(
    (response) => response.Items ?? [],
  );
}

export async function getBookLibraries(session: Session, signal?: AbortSignal) {
  const views = await getUserViews(session, signal);
  return views.filter((view) => view.CollectionType === 'books');
}

/** Fetches every book and folder of the given library roots, honouring the folder tree via ParentId. */
export async function getAllLibraryEntries(
  session: Session,
  roots: BaseItem[],
  signal?: AbortSignal,
): Promise<BaseItem[]> {
  const pageSize = 500;
  const all: BaseItem[] = [];
  for (const root of roots) {
    let startIndex = 0;
    for (let guard = 0; guard < 400; guard++) {
      const response = await getBooks(
        session,
        { parentId: root.Id, includeItemTypes: ['Book', 'Folder'], limit: pageSize, startIndex },
        signal,
      );
      const items = response.Items ?? [];
      all.push(...items);
      startIndex += items.length;
      const total = response.TotalRecordCount ?? startIndex;
      if (items.length === 0 || startIndex >= total) break;
    }
  }
  return all;
}

export function getCurrentUser(session: Session) {
  return request<UserDto>(session, '/Users/Me');
}

export function setPlayed(session: Session, itemId: string, played: boolean) {
  return request<unknown>(session, `/UserPlayedItems/${itemId}`, {
    method: played ? 'POST' : 'DELETE',
    query: { userId: session.userId },
  });
}

export function setFavorite(session: Session, itemId: string, favorite: boolean) {
  return request<unknown>(session, `/UserFavoriteItems/${itemId}`, {
    method: favorite ? 'POST' : 'DELETE',
    query: { userId: session.userId },
  });
}

export function pushProgress(session: Session, itemId: string, percent: number) {
  const clamped = Math.max(0, Math.min(1, percent));
  return request<unknown>(session, `/UserItems/${itemId}/UserData`, {
    method: 'POST',
    query: { userId: session.userId },
    body: {
      PlaybackPositionTicks: Math.round(clamped * PROGRESS_SCALE_TICKS),
      PlayedPercentage: clamped * 100,
      LastPlayedDate: new Date().toISOString(),
      Played: clamped >= 0.995,
    },
  });
}

export function getItemPrefs(session: Session, itemId: string, signal?: AbortSignal) {
  return request<DisplayPreferences>(session, `/DisplayPreferences/${itemId}`, {
    signal,
    query: { userId: session.userId, client: PREFS_CLIENT },
  });
}

export function setItemPrefs(session: Session, itemId: string, prefs: DisplayPreferences) {
  return request<unknown>(session, `/DisplayPreferences/${itemId}`, {
    method: 'POST',
    query: { userId: session.userId, client: PREFS_CLIENT },
    body: prefs,
  });
}

export function logout(session: Session) {
  return request<unknown>(session, '/Sessions/Logout', { method: 'POST', timeoutMs: 8_000 });
}

/* ----------------------------------- URLs ----------------------------------- */

export function imageUrl(
  session: Pick<Session, 'serverUrl'>,
  item: Pick<BaseItem, 'Id' | 'ImageTags'>,
  opts: { width?: number; height?: number; quality?: number; type?: string } = {},
): string | undefined {
  const type = opts.type ?? 'Primary';
  const tag = item.ImageTags?.[type];
  if (!tag) return undefined;
  return `${session.serverUrl}/Items/${item.Id}/Images/${type}${buildQuery({
    tag,
    quality: opts.quality ?? 90,
    fillWidth: opts.width ? Math.round(opts.width) : undefined,
    fillHeight: opts.height ? Math.round(opts.height) : undefined,
  })}`;
}

export function downloadUrl(session: Pick<Session, 'serverUrl'>, itemId: string): string {
  return `${session.serverUrl}/Items/${itemId}/Download`;
}

export function authHeaders(session: Session): Record<string, string> {
  return { Authorization: authHeader(session.deviceId, session.token) };
}

/** Resolves a playable file URL for an item. Download endpoint carries auth via headers. */
export function bookDownloadUrl(session: Session, itemId: string): string {
  return downloadUrl(session, itemId);
}

export interface FetchBlobProgress {
  loaded: number;
  total: number | null;
}

export async function fetchAuthorizedBlob(
  session: Session,
  url: string,
  options: { signal?: AbortSignal; onProgress?: (progress: FetchBlobProgress) => void } = {},
): Promise<Blob> {
  const response = await fetch(url, { headers: authHeaders(session), signal: options.signal });
  if (!response.ok) {
    throw new JellyfinError(
      response.status === 401 ? 'Your session expired. Sign in again.' : `Server returned ${response.status}.`,
      response.status,
    );
  }
  const totalHeader = response.headers.get('Content-Length');
  const total = totalHeader ? Number(totalHeader) : null;
  if (!response.body) return response.blob();

  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value as unknown as BlobPart);
      loaded += value.byteLength;
      options.onProgress?.({ loaded, total });
    }
  }
  const type = response.headers.get('Content-Type') ?? 'application/octet-stream';
  return new Blob(chunks, { type });
}

export function serverVersionOf(source: MediaSourceInfo | undefined, item: BaseItem): string {
  if (source?.ETag) return source.ETag;
  const size = source?.Size ?? '';
  const modified = source?.DateModified ?? '';
  const path = source?.Path ?? item.Path ?? '';
  return `${size}|${modified}|${path}`;
}

export function primarySource(item: BaseItem): MediaSourceInfo | undefined {
  return item.MediaSources?.[0];
}
