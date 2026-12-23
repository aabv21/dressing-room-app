jest.mock('expo-file-system', () =>
  jest.requireActual<typeof import('../../test/memoryFileSystem')>('../../test/memoryFileSystem').memoryFileSystem(),
);
// The file name comes from the account client, which would load the Supabase client.
jest.mock('../../lib/supabase', () => ({ supabase: {} }));

import { exportFixture } from '../../test/exportFixture';
import { mockFs, resetMemoryFs } from '../../test/memoryFileSystem';
import { buildManifest } from '../archiveManifest';
import { decodeManifest, discardPicked, openPickedArchive, writeExportFile } from '../archiveFiles';
import { openArchive } from '../zipReader';

const NOW = new Date(2026, 11, 11, 10, 0);
const ZIP_URI = 'file:///cache/dressing-room-export-2026-12-11.zip';

beforeEach(() => {
  resetMemoryFs();
  mockFs.dirs.add('file:///cache');
});

function serveEveryPhoto(): void {
  for (const { url } of buildManifest(exportFixture()).downloads) mockFs.remote.set(url, new Uint8Array(url.length).fill(9));
}

describe('writeExportFile', () => {
  test('writes the ZIP to the cache, every photo in it, and leaves no temporary file or open handle', async () => {
    serveEveryPhoto();
    const progress: [number, number][] = [];

    const file = await writeExportFile(exportFixture(), (done, total) => progress.push([done, total]), NOW);

    expect(file.uri).toBe(ZIP_URI);
    expect(mockFs.openHandles).toBe(0);
    expect([...mockFs.files.keys()]).toEqual([ZIP_URI]);
    expect(mockFs.dirs.has('file:///cache/export-photos')).toBe(false);
    expect(progress.at(-1)).toEqual([7, 7]);
    const bytes = mockFs.files.get(ZIP_URI) ?? new Uint8Array();
    const opened = await openArchive({ size: bytes.length, read: (offset, length) => Promise.resolve(bytes.slice(offset, offset + length)) });
    expect(opened.ok && opened.archive.entries.size).toBe(8);
  });

  test('replaces a ZIP of the same day', async () => {
    serveEveryPhoto();
    mockFs.files.set(ZIP_URI, new Uint8Array(100_000).fill(1));

    await writeExportFile(exportFixture(), () => undefined, NOW);

    const bytes = mockFs.files.get(ZIP_URI) ?? new Uint8Array();
    expect((await openArchive({ size: bytes.length, read: (offset, length) => Promise.resolve(bytes.slice(offset, offset + length)) })).ok).toBe(true);
  });

  test('a failed download deletes the partial ZIP and the temporary photos, closes the file and rejects', async () => {
    serveEveryPhoto();
    const [, , third] = buildManifest(exportFixture()).downloads;
    mockFs.remote.set(third?.url ?? '', new Error('UnableToDownload 400'));

    await expect(writeExportFile(exportFixture(), () => undefined, NOW)).rejects.toThrow('UnableToDownload');

    expect(mockFs.files.size).toBe(0);
    expect(mockFs.dirs.has('file:///cache/export-photos')).toBe(false);
    expect(mockFs.openHandles).toBe(0);
  });
});

describe('openPickedArchive', () => {
  test('reads each range from its own offset, one read at a time, and closes', async () => {
    mockFs.files.set('file:///cache/DocumentPicker/a.zip', Uint8Array.from({ length: 100 }, (_, i) => i));
    const file = openPickedArchive('file:///cache/DocumentPicker/a.zip');

    const [a, b] = await Promise.all([file.read(10, 3), file.read(90, 20)]);

    expect(file.size).toBe(100);
    expect(a).toEqual(new Uint8Array([10, 11, 12]));
    expect(b).toEqual(Uint8Array.from({ length: 10 }, (_, i) => 90 + i));
    file.close();
    expect(mockFs.openHandles).toBe(0);
  });
});

describe('decodeManifest', () => {
  const text = '{"note":"Lino, talla M, ñandú"}';

  test('decodes UTF-8 and refuses bytes that are not', async () => {
    expect(await decodeManifest(new TextEncoder().encode(text))).toBe(text);
    await expect(decodeManifest(new Uint8Array([0xff, 0xfe, 0x00]))).rejects.toThrow();
  });

  test('without TextDecoder, goes through a cache file and leaves none behind', async () => {
    const original = globalThis.TextDecoder;
    // @ts-expect-error -- a runtime without TextDecoder, as an older engine would be.
    delete globalThis.TextDecoder;
    mockFs.files.clear();
    try {
      // The in-memory File reads its bytes back as text through Node's own decoder.
      const decoded = decodeManifest(new TextEncoder().encode(text));
      globalThis.TextDecoder = original;
      expect(await decoded).toBe(text);
    } finally {
      globalThis.TextDecoder = original;
    }
    expect(mockFs.files.size).toBe(0);
  });
});

test('discardPicked deletes the picked copy, and a missing one is fine', () => {
  mockFs.files.set('file:///cache/DocumentPicker/a.zip', new Uint8Array([1]));

  discardPicked('file:///cache/DocumentPicker/a.zip');
  discardPicked('file:///cache/DocumentPicker/a.zip');

  expect(mockFs.files.size).toBe(0);
});
