import type { DownloadRow, ItemRow, ProgressRow, QueueRow } from './db';

export type DeviceStatus = 'available' | 'queued' | 'downloading' | 'error' | 'missing' | 'outdated' | 'notDownloaded';

export function deviceStatusOf(download: DownloadRow | undefined, item: ItemRow | undefined): DeviceStatus {
  if (!download) return 'notDownloaded';
  if (download.status === 'queued') return 'queued';
  if (download.status === 'downloading') return 'downloading';
  if (download.status === 'error') return 'error';
  if (download.status === 'missing') return 'missing';
  if (download.status === 'done') {
    if (item?.etag && download.etag && item.etag !== download.etag) return 'outdated';
    return 'available';
  }
  return 'notDownloaded';
}

export function isOnDevice(status: DeviceStatus): boolean {
  return status === 'available' || status === 'outdated';
}

export function readPercent(progress: ProgressRow | undefined, item: ItemRow | undefined): number {
  // A finished book on the server must never look "in progress" just because an
  // older local percentage is still stored.
  if (item?.played) return 1;
  if (progress) return Math.max(0, Math.min(1, progress.percent));
  if (item) return Math.max(0, Math.min(1, item.serverPercent));
  return 0;
}

export function isReading(percent: number): boolean {
  return percent > 0.005 && percent < 0.995;
}

export function isFinished(percent: number): boolean {
  return percent >= 0.995;
}

export function pendingForItem(queue: QueueRow[], itemId: string): number {
  return queue.filter((row) => row.itemId === itemId).length;
}

export function timeAgo(timestamp: number, locale: string): string {
  if (!timestamp) return '';
  const diff = Math.max(0, Date.now() - timestamp);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return locale === 'ru-RU' ? 'только что' : 'just now';
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (minutes < 60) return formatter.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return formatter.format(-hours, 'hour');
  const days = Math.floor(hours / 24);
  if (days < 30) return formatter.format(-days, 'day');
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(timestamp);
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

export function formatDateTime(timestamp: number, locale: string): string {
  if (!timestamp) return '';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp);
}
