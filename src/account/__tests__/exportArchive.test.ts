import { exportFixture, id } from '../../test/exportFixture';
import { buildManifest, FORMAT_VERSION, garmentPhotoEntry, MANIFEST_NAME, wearPhotoEntry, wishlistPhotoEntry } from '../archiveManifest';
import { writeExportArchive } from '../exportArchive';
import { openArchive, type RandomAccess } from '../zipReader';
import { ZipWriter } from '../zipWriter';

const MODIFIED = new Date('2026-12-11T10:20:30Z');

function memoryWriter(): { writer: ZipWriter; finished: () => boolean; source: () => RandomAccess } {
  const chunks: Uint8Array[] = [];
  let finished = false;
  const writer = new ZipWriter({ write: (bytes) => Promise.resolve(void chunks.push(bytes.slice())) }, MODIFIED);
  const finish = writer.finish.bind(writer);
  writer.finish = async () => {
    finished = true;
    await finish();
  };
  return {
    writer,
    finished: () => finished,
    source: () => {
      const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
      let at = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, at);
        at += chunk.length;
      }
      return { size: bytes.length, read: (offset, length) => Promise.resolve(bytes.slice(offset, offset + length)) };
    },
  };
}

/** Each URL's bytes: its own length, so every photo differs. */
const bytesFor = (url: string): Uint8Array => new Uint8Array(url.length).fill(url.length % 251);

describe('buildManifest', () => {
  test('names each photo by its entry, keeps null, and lists one download per photo', () => {
    const data = exportFixture();

    const { manifest, downloads } = buildManifest(data);

    expect(manifest.formatVersion).toBe(FORMAT_VERSION);
    expect(manifest.photos).toEqual([
      { garmentId: id(1), full: garmentPhotoEntry(id(1), 'full'), thumb: garmentPhotoEntry(id(1), 'thumb') },
      { garmentId: id(2), full: garmentPhotoEntry(id(2), 'full'), thumb: null },
    ]);
    expect(manifest.wearPhotos).toEqual([{ wearId: id(201), full: wearPhotoEntry(id(201), 'full'), thumb: wearPhotoEntry(id(201), 'thumb') }]);
    expect(manifest.wishlistPhotos).toEqual([
      { itemId: id(501), full: wishlistPhotoEntry(id(501), 'full'), thumb: wishlistPhotoEntry(id(501), 'thumb') },
    ]);
    expect(downloads).toEqual([
      { url: data.photos[0]?.full, entry: garmentPhotoEntry(id(1), 'full') },
      { url: data.photos[0]?.thumb, entry: garmentPhotoEntry(id(1), 'thumb') },
      { url: data.photos[1]?.full, entry: garmentPhotoEntry(id(2), 'full') },
      { url: data.wearPhotos[0]?.full, entry: wearPhotoEntry(id(201), 'full') },
      { url: data.wearPhotos[0]?.thumb, entry: wearPhotoEntry(id(201), 'thumb') },
      { url: data.wishlistPhotos[0]?.full, entry: wishlistPhotoEntry(id(501), 'full') },
      { url: data.wishlistPhotos[0]?.thumb, entry: wishlistPhotoEntry(id(501), 'thumb') },
    ]);
  });

  test('keeps every other section as the function sent it', () => {
    const data = exportFixture();

    const { manifest } = buildManifest(data);

    const { formatVersion, photos, wearPhotos, wishlistPhotos, ...rest } = manifest;
    const { photos: p, wearPhotos: w, wishlistPhotos: l, ...original } = data;
    expect([formatVersion, photos.length, wearPhotos.length, wishlistPhotos.length, p.length, w.length, l.length]).toEqual([2, 2, 1, 1, 2, 1, 1]);
    expect(rest).toEqual(original);
  });

  test('leaves out a photo whose id an import would refuse', () => {
    const data = { ...exportFixture(), photos: [{ garmentId: '../escape', full: 'https://example.test/a', thumb: null }] };

    const { manifest, downloads } = buildManifest(data);

    expect(manifest.photos).toEqual([{ garmentId: '../escape', full: null, thumb: null }]);
    expect(downloads.map((download) => download.url)).not.toContain('https://example.test/a');
  });
});

describe('writeExportArchive', () => {
  test('writes the manifest first, then every photo under its name', async () => {
    const zip = memoryWriter();
    const data = exportFixture();

    await writeExportArchive(data, { writer: zip.writer, download: (url) => Promise.resolve(bytesFor(url)) });

    expect(zip.finished()).toBe(true);
    const opened = await openArchive(zip.source());
    if (!opened.ok) throw new Error(opened.error);
    const names = [...opened.archive.entries.values()].sort((a, b) => a.headerOffset - b.headerOffset).map((entry) => entry.name);
    const { manifest, downloads } = buildManifest(data);
    expect(names).toEqual([MANIFEST_NAME, ...downloads.map((download) => download.entry)]);
    const written = JSON.parse(new TextDecoder().decode((await opened.archive.read(MANIFEST_NAME)) ?? new Uint8Array())) as unknown;
    expect(written).toEqual(manifest);
    for (const download of downloads) {
      expect(await opened.archive.read(download.entry)).toEqual(bytesFor(download.url));
    }
  });

  test('keeps at most four downloads in flight, and reports progress to the end', async () => {
    const zip = memoryWriter();
    let inFlight = 0;
    let most = 0;
    const progress: [number, number][] = [];
    const download = async (url: string): Promise<Uint8Array> => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
      return bytesFor(url);
    };

    await writeExportArchive(exportFixture(), {
      writer: zip.writer,
      download,
      onProgress: (done, total) => {
        progress.push([done, total]);
      },
    });

    expect(most).toBe(4);
    expect(progress.at(0)).toEqual([0, 7]);
    expect(progress.at(-1)).toEqual([7, 7]);
  });

  test('a download that fails on the third photo rejects, waits for the others and never finishes the file', async () => {
    const zip = memoryWriter();
    let calls = 0;
    let settled = 0;
    const download = async (url: string): Promise<Uint8Array> => {
      calls += 1;
      const call = calls;
      await new Promise((resolve) => setTimeout(resolve, call));
      settled += 1;
      if (call === 3) throw new Error('UnableToDownload 403');
      return bytesFor(url);
    };

    await expect(writeExportArchive(exportFixture(), { writer: zip.writer, download })).rejects.toThrow('403');

    expect(zip.finished()).toBe(false);
    expect(settled).toBe(calls);
  });

  test('refuses a photo larger than an import takes', async () => {
    const zip = memoryWriter();

    await expect(
      writeExportArchive(exportFixture(), { writer: zip.writer, download: () => Promise.resolve(new Uint8Array(2 * 1024 * 1024 + 1)) }),
    ).rejects.toThrow('too large');
    expect(zip.finished()).toBe(false);
  });
});
