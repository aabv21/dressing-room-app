// The export and import files on the device, through expo-file-system: the ZIP written entry by
// entry, its photos downloaded one file each, and a picked file read by byte range.

import { File, FileMode, Paths } from 'expo-file-system';

import { exportFileName, type DataExport } from './accountClient';
import { exportPhotosFolder } from './deviceFiles';
import { writeExportArchive } from './exportArchive';
import type { RandomAccess } from './zipReader';
import { ZipWriter } from './zipWriter';

function deleteQuietly(target: { exists: boolean; delete(): void }): void {
  try {
    if (target.exists) target.delete();
  } catch {
    // The cache directory is the OS's to purge.
  }
}

/**
 * Writes `dressing-room-export-<day>.zip` in the cache directory, replacing that day's earlier one.
 * On any failure nothing is left behind (no partial ZIP, no downloaded photo) and the error is rethrown.
 */
export async function writeExportFile(data: DataExport, onProgress: (done: number, total: number) => void, now: Date = new Date()): Promise<File> {
  const file = new File(Paths.cache, exportFileName(now, 'zip'));
  const photos = exportPhotosFolder();
  deleteQuietly(file);
  file.create();
  photos.create({ intermediates: true, idempotent: true });
  const handle = file.open(FileMode.WriteOnly);
  let downloaded = 0;
  try {
    const writer = new ZipWriter({ write: (bytes) => handle.writeBytes(bytes) }, now);
    await writeExportArchive(data, {
      writer,
      onProgress,
      download: async (url) => {
        downloaded += 1;
        const photo = await File.downloadFileAsync(url, new File(photos, `${String(downloaded)}.webp`), { idempotent: true });
        try {
          return await photo.bytes();
        } finally {
          deleteQuietly(photo);
        }
      },
    });
    handle.close();
    return file;
  } catch (error) {
    handle.close();
    deleteQuietly(file);
    throw error;
  } finally {
    deleteQuietly(photos);
  }
}

/** A picked file read by byte range; reads are queued, since a handle's offset is shared. */
export function openPickedArchive(uri: string): RandomAccess & { close(): void } {
  const handle = new File(uri).open(FileMode.ReadOnly);
  const size = handle.size ?? 0;
  let queue: Promise<unknown> = Promise.resolve();
  return {
    size,
    read: (offset, length) => {
      const read = queue.then(() => {
        handle.offset = offset;
        return handle.readBytes(length);
      });
      queue = read.catch(() => undefined);
      return read;
    },
    close: () => {
      handle.close();
    },
  };
}

/** Deletes expo-document-picker's copy of a picked file: it holds a whole export, body measurements included. */
export function discardPicked(uri: string): void {
  deleteQuietly(new File(uri));
}

/** The manifest's text; strict UTF-8, so a file that isn't one throws. Without `TextDecoder`, through a file. */
export async function decodeManifest(bytes: Uint8Array): Promise<string> {
  if (typeof TextDecoder === 'function') return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const file = new File(Paths.cache, 'import-manifest.json');
  try {
    await file.write(bytes);
    return await file.text();
  } finally {
    deleteQuietly(file);
  }
}
