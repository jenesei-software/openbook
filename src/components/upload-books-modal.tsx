import { useEffect, useMemo, useRef, useState } from 'react';
import type { FolderRow } from '../lib/data/db';
import {
  createLocalFolder,
  importLocalBook,
  LOCAL_BOOK_EXTENSIONS,
  localFormatForFile,
} from '../lib/data/local-library';
import { useFoldersList } from '../lib/data/queries';
import { formatBytes } from '../lib/data/status';
import { useI18n } from '../lib/i18n/i18n';
import { Button, Modal, Progress, Select, TextInput } from './ui/core';
import { Upload } from './ui/icon/index';
import { notifications } from './ui/notifications';

interface UploadBooksModalProps {
  opened: boolean;
  onClose: () => void;
  defaultFolderId?: string | null;
  onUploaded?: (count: number) => void;
}

interface UploadEntry {
  key: string;
  file: File;
  status: 'pending' | 'uploading' | 'done' | 'error';
  progress: number;
  error?: string;
}

function flattenFolders(folders: FolderRow[]): Array<{ folder: FolderRow; depth: number }> {
  const children = new Map<string | null, FolderRow[]>();
  const ids = new Set(folders.map((folder) => folder.id));
  for (const folder of folders) {
    const parentId = folder.parentId && ids.has(folder.parentId) ? folder.parentId : null;
    const list = children.get(parentId) ?? [];
    list.push(folder);
    children.set(parentId, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.sortName.localeCompare(b.sortName));
  const out: Array<{ folder: FolderRow; depth: number }> = [];
  const walk = (parentId: string | null, depth: number, seen: Set<string>) => {
    for (const folder of children.get(parentId) ?? []) {
      if (seen.has(folder.id)) continue;
      seen.add(folder.id);
      out.push({ folder, depth });
      walk(folder.id, depth + 1, seen);
    }
  };
  walk(null, 0, new Set());
  return out;
}

export function UploadBooksModal({ opened, onClose, defaultFolderId, onUploaded }: UploadBooksModalProps) {
  const { t } = useI18n();
  const allFolders = useFoldersList();
  const localFolders = useMemo(() => allFolders.filter((folder) => folder.source === 'local'), [allFolders]);
  const folderTree = useMemo(() => flattenFolders(localFolders), [localFolders]);
  const [folderId, setFolderId] = useState('__root__');
  const [newFolderName, setNewFolderName] = useState('');
  const [entries, setEntries] = useState<UploadEntry[]>([]);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (opened && !wasOpenRef.current) {
      const valid = defaultFolderId && localFolders.some((folder) => folder.id === defaultFolderId);
      setFolderId(valid ? defaultFolderId : '__root__');
      setNewFolderName('');
      setEntries([]);
      setUploading(false);
    }
    wasOpenRef.current = opened;
  }, [opened, defaultFolderId, localFolders]);

  const folderOptions = useMemo(
    () => [
      { value: '__root__', label: t('upload.rootFolder') },
      ...folderTree.map(({ folder, depth }) => ({
        value: folder.id,
        label: `${depth > 0 ? `${'— '.repeat(depth)}` : ''}${folder.name}`,
      })),
    ],
    [folderTree, t],
  );

  const handleCreateFolder = () => {
    const name = newFolderName.trim();
    if (!name) {
      notifications.show({ title: t('upload.folderNameRequired'), color: 'orange' });
      return;
    }
    try {
      const folder = createLocalFolder(name, folderId === '__root__' ? null : folderId);
      setFolderId(folder.id);
      setNewFolderName('');
      notifications.show({ title: t('upload.folderCreated'), color: 'green' });
    } catch (error) {
      notifications.show({
        title: t('common.error'),
        message: error instanceof Error ? error.message : String(error),
        color: 'red',
      });
    }
  };

  const handleFiles = (files: FileList | null) => {
    if (!files) return;
    const next = Array.from(files).map((file, index) => ({
      key: `${file.name}:${file.size}:${file.lastModified}:${index}:${Date.now()}`,
      file,
      status: 'pending' as const,
      progress: 0,
    }));
    setEntries((previous) => [...previous, ...next]);
  };

  const updateEntry = (key: string, patch: Partial<UploadEntry>) => {
    setEntries((previous) => previous.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)));
  };

  const handleUpload = async () => {
    const pending = entries.filter((entry) => entry.status === 'pending' || entry.status === 'error');
    if (pending.length === 0 || uploading) return;
    setUploading(true);
    let uploaded = 0;
    let hadErrors = false;
    for (const entry of pending) {
      const format = localFormatForFile(entry.file.name);
      if (!format) {
        hadErrors = true;
        updateEntry(entry.key, {
          status: 'error',
          error: t('upload.unsupported', { name: entry.file.name }),
        });
        continue;
      }
      updateEntry(entry.key, { status: 'uploading', progress: 0, error: undefined });
      try {
        await importLocalBook(entry.file, folderId === '__root__' ? null : folderId, (loaded, total) => {
          const percent = total > 0 ? Math.min(1, loaded / total) : 0;
          updateEntry(entry.key, { progress: percent });
        });
        updateEntry(entry.key, { status: 'done', progress: 1 });
        uploaded += 1;
      } catch (error) {
        hadErrors = true;
        const message = error instanceof Error ? error.message : String(error);
        updateEntry(entry.key, { status: 'error', error: t('upload.error', { name: entry.file.name, message }) });
      }
    }
    setUploading(false);
    if (uploaded > 0) {
      notifications.show({ title: t('upload.done', { count: uploaded }), color: 'green' });
      onUploaded?.(uploaded);
    }
    if (!hadErrors) onClose();
  };

  const hasPending = entries.some((entry) => entry.status === 'pending' || entry.status === 'error');

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (!uploading) onClose();
      }}
      title={t('upload.title')}
      size='md'
    >
      <div className='flex flex-col gap-4'>
        <div className='flex flex-col gap-1.5'>
          <span className='text-sm font-medium text-[var(--foreground)]'>{t('upload.folder')}</span>
          <Select
            value={folderId}
            onChange={(value: string | null) => value && setFolderId(value)}
            data={folderOptions}
            disabled={uploading}
          />
        </div>

        <div className='flex items-end gap-2'>
          <div className='min-w-0 flex-1'>
            <TextInput
              label={t('upload.newFolderPlaceholder')}
              value={newFolderName}
              disabled={uploading}
              onChange={(event: any) => setNewFolderName(event.currentTarget.value)}
              onKeyDown={(event: any) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  handleCreateFolder();
                }
              }}
            />
          </div>
          <Button variant='default' onClick={handleCreateFolder} disabled={uploading}>
            {t('upload.createFolder')}
          </Button>
        </div>

        <div className='flex flex-col gap-2'>
          <input
            ref={inputRef}
            type='file'
            multiple
            accept={LOCAL_BOOK_EXTENSIONS.map((ext) => `.${ext}`).join(',')}
            className='hidden'
            onChange={(event) => {
              handleFiles(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
          />
          <div className='flex flex-wrap items-center gap-2'>
            <Button variant='default' onClick={() => inputRef.current?.click()} disabled={uploading}>
              <Upload size={16} />
              {t('upload.chooseFiles')}
            </Button>
            <span className='text-xs text-[var(--muted)]'>{t('upload.formatsHint')}</span>
          </div>

          {entries.length === 0 ? (
            <p className='rounded-xl bg-[var(--default)] px-3 py-2.5 text-sm text-[var(--muted)]'>
              {t('upload.noFiles')}
            </p>
          ) : (
            <div className='flex max-h-[280px] flex-col divide-y divide-[var(--separator)] overflow-y-auto rounded-xl border border-[var(--separator)] px-3'>
              {entries.map((entry) => (
                <div key={entry.key} className='flex flex-col gap-1.5 py-2.5'>
                  <div className='flex items-center justify-between gap-3 text-sm'>
                    <span className='min-w-0 flex-1 truncate font-medium'>{entry.file.name}</span>
                    <span className='shrink-0 text-xs tabular-nums text-[var(--muted)]'>
                      {entry.status === 'done'
                        ? '✓'
                        : entry.status === 'uploading'
                          ? `${Math.round(entry.progress * 100)}%`
                          : formatBytes(entry.file.size)}
                    </span>
                  </div>
                  {entry.status === 'uploading' && <Progress value={Math.round(entry.progress * 100)} />}
                  {entry.status === 'error' && <span className='text-xs text-[var(--danger)]'>{entry.error}</span>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className='flex justify-end gap-2'>
          <Button variant='default' onClick={onClose} disabled={uploading}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void handleUpload()} loading={uploading} disabled={!hasPending || uploading}>
            {uploading ? t('upload.uploading') : t('upload.submit')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
