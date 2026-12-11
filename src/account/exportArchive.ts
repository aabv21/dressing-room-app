// "Export my data" as one file: the manifest, then each photo downloaded and appended in turn
// (docs/architecture.md#exporting-and-importing-a-closet).

import type { DataExport } from './accountClient';
import { buildManifest, MANIFEST_NAME } from './archiveManifest';
import { ARCHIVE_LIMITS } from './zipReader';
import type { ZipWriter } from './zipWriter';

export type ExportArchiveDeps = {
  writer: ZipWriter;
  /** A photo's bytes; rejects when it can't be fetched. */
  download(url: string): Promise<Uint8Array>;
  onProgress?(done: number, total: number): void;
  concurrency?: number;
};

const DOWNLOADS_IN_FLIGHT = 4;

/**
 * Writes the archive and finishes it. Each photo is tried twice (one network blip shouldn't cost every
 * photo), and only the downloads in flight are held. Any failure rejects once those have settled, so
 * the caller can delete their files, and leaves the archive unfinished.
 */
export async function writeExportArchive(data: DataExport, deps: ExportArchiveDeps): Promise<void> {
  const { manifest, downloads } = buildManifest(data);
  await deps.writer.add(MANIFEST_NAME, new TextEncoder().encode(JSON.stringify(manifest, null, 2)));
  const total = downloads.length;
  deps.onProgress?.(0, total);
  // In download order; each is dropped once appended, so a written photo can be collected.
  const inFlight: Promise<Uint8Array>[] = [];
  let started = 0;
  const start = (): void => {
    const next = downloads.at(started);
    if (next === undefined) return;
    started += 1;
    const download = deps.download(next.url).catch(() => deps.download(next.url));
    // Awaited in order below; this only keeps a later failure from going unhandled meanwhile.
    download.catch(() => undefined);
    inFlight.push(download);
  };
  for (let i = 0; i < (deps.concurrency ?? DOWNLOADS_IN_FLIGHT); i += 1) start();
  try {
    for (const [index, { entry }] of downloads.entries()) {
      const bytes = await inFlight.shift();
      if (bytes === undefined || bytes.length > ARCHIVE_LIMITS.maxPhotoBytes) throw new Error('export: photo too large');
      await deps.writer.add(entry, bytes);
      deps.onProgress?.(index + 1, total);
      start();
    }
  } catch (error) {
    await Promise.allSettled(inFlight);
    throw error;
  }
  await deps.writer.finish();
}
