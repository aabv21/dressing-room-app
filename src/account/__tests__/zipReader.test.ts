import { ARCHIVE_LIMITS, ArchiveDamagedError, openArchive, type RandomAccess } from '../zipReader';
import { crc32, ZipWriter } from '../zipWriter';

const MODIFIED = new Date('2026-12-11T10:20:30Z');
const G1 = '10000000-0000-4000-8000-000000000001';
const G2 = '10000000-0000-4000-8000-000000000002';
const W1 = '20000000-0000-4000-8000-000000000001';

const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);
const MANIFEST = ascii('{"formatVersion":2}');

async function zipOf(entries: readonly (readonly [string, Uint8Array])[]): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = new ZipWriter({ write: (bytes) => Promise.resolve(void chunks.push(bytes.slice())) }, MODIFIED);
  for (const [name, data] of entries) await writer.add(name, data);
  await writer.finish();
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** A random-access view of `bytes` that records every read. */
function sourceOf(bytes: Uint8Array): RandomAccess & { reads: [number, number][] } {
  const reads: [number, number][] = [];
  return {
    size: bytes.length,
    reads,
    read: (offset, length) => {
      reads.push([offset, length]);
      return Promise.resolve(bytes.slice(offset, offset + length));
    },
  };
}

const view = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Offsets of the end record, the central directory and each central record, read the plain way. */
function layout(zip: Uint8Array): { end: number; central: number[] } {
  const end = zip.length - 22;
  const central: number[] = [];
  let at = view(zip).getUint32(end + 16, true);
  for (let i = 0; i < view(zip).getUint16(end + 10, true); i += 1) {
    central.push(at);
    at += 46 + view(zip).getUint16(at + 28, true);
  }
  return { end, central };
}

const photoEntries = (): [string, Uint8Array][] => [
  ['manifest.json', MANIFEST],
  [`photos/${G1}/full.webp`, new Uint8Array([1, 2, 3, 4])],
  [`photos/wears/${W1}/thumb.webp`, new Uint8Array([5, 6])],
];

describe('openArchive', () => {
  test('reads back what the writer wrote, entry by entry', async () => {
    const result = await openArchive(sourceOf(await zipOf(photoEntries())));

    if (!result.ok) throw new Error(result.error);
    expect([...result.archive.entries.keys()].sort()).toEqual(['manifest.json', `photos/${G1}/full.webp`, `photos/wears/${W1}/thumb.webp`].sort());
    expect(await result.archive.read('manifest.json')).toEqual(MANIFEST);
    expect(await result.archive.read(`photos/wears/${W1}/thumb.webp`)).toEqual(new Uint8Array([5, 6]));
    expect(await result.archive.read(`photos/${G2}/full.webp`)).toBeNull();
  });

  test('a JSON export or any other file is not an export', async () => {
    expect(await openArchive(sourceOf(ascii('{"exportedAt":"2026-12-11","garments":[]}')))).toEqual({ ok: false, error: 'notExport' });
    expect(await openArchive(sourceOf(new Uint8Array(10)))).toEqual({ ok: false, error: 'notExport' });
  });

  test('a ZIP without manifest.json is not an export', async () => {
    expect(await openArchive(sourceOf(await zipOf([[`photos/${G1}/full.webp`, new Uint8Array([1])]])))).toEqual({ ok: false, error: 'notExport' });
  });

  test('a comment after the end record is not this format', async () => {
    const zip = await zipOf(photoEntries());
    const commented = new Uint8Array(zip.length + 4);
    commented.set(zip);
    view(commented).setUint16(zip.length - 2, 4, true);
    commented.set(ascii('note'), zip.length);

    expect((await openArchive(sourceOf(commented))).ok).toBe(false);
  });

  test.each([
    ['a deflated entry', (zip: Uint8Array, at: number) => {
      view(zip).setUint16(at + 10, 8, true);
    }],
    ['an encrypted entry', (zip: Uint8Array, at: number) => {
      view(zip).setUint16(at + 8, 1, true);
    }],
    ['a data descriptor', (zip: Uint8Array, at: number) => {
      view(zip).setUint16(at + 8, 8, true);
    }],
    ['an extra field', (zip: Uint8Array, at: number) => {
      view(zip).setUint16(at + 30, 4, true);
    }],
    ['an entry comment', (zip: Uint8Array, at: number) => {
      view(zip).setUint16(at + 32, 4, true);
    }],
    ['sizes that differ (compression)', (zip: Uint8Array, at: number) => {
      view(zip).setUint32(at + 20, 2, true);
    }],
  ])('refuses %s as unsupported', async (_, patch) => {
    const zip = await zipOf(photoEntries());
    const second = layout(zip).central[1] ?? 0;
    patch(zip, second);

    expect(await openArchive(sourceOf(zip))).toEqual({ ok: false, error: 'unsupported' });
  });

  test.each([['../evil.webp'], ['photos/../../evil.webp'], ['/etc/passwd'], ['photos\\evil.webp'], ['C:/evil.webp'], [`photos/${G1}/../full.webp`]])(
    'refuses the unsafe name %s',
    async (name) => {
      const zip = await zipOf([['manifest.json', MANIFEST], [name, new Uint8Array([1])]]);

      expect(await openArchive(sourceOf(zip))).toEqual({ ok: false, error: 'unsafeName' });
    },
  );

  test('refuses a name with a NUL byte as unsafe', async () => {
    const zip = await zipOf([['manifest.json', MANIFEST], ['photos/aXb.webp', new Uint8Array([1])]]);
    const second = layout(zip).central[1] ?? 0;
    zip[second + 46 + 'photos/a'.length] = 0;

    expect(await openArchive(sourceOf(zip))).toEqual({ ok: false, error: 'unsafeName' });
  });

  test.each([['__MACOSX/._manifest.json'], ['.DS_Store'], [`photos/${G1}/full.jpg`], ['photos/ABCDEF00-0000-4000-8000-000000000001/full.webp'], ['photos/not-a-uuid/full.webp'], ['notes.txt']])(
    'refuses %s, which an export never holds',
    async (name) => {
      const zip = await zipOf([['manifest.json', MANIFEST], [name, new Uint8Array([1])]]);

      expect(await openArchive(sourceOf(zip))).toEqual({ ok: false, error: 'unsupported' });
    },
  );

  test('refuses more entries than the limit, before reading the directory', async () => {
    const zip = await zipOf(photoEntries());
    const source = sourceOf(zip);

    expect(await openArchive(source, { ...ARCHIVE_LIMITS, maxEntries: 2 })).toEqual({ ok: false, error: 'tooLarge' });
    expect(source.reads).toEqual([[zip.length - 22, 22]]);
  });

  test('refuses a photo over its limit and a manifest over its own', async () => {
    const zip = await zipOf(photoEntries());

    expect(await openArchive(sourceOf(zip), { ...ARCHIVE_LIMITS, maxPhotoBytes: 3 })).toEqual({ ok: false, error: 'tooLarge' });
    expect(await openArchive(sourceOf(zip), { ...ARCHIVE_LIMITS, maxManifestBytes: 4 })).toEqual({ ok: false, error: 'tooLarge' });
  });

  test('refuses a file over the archive limit without reading it', async () => {
    const source = { size: ARCHIVE_LIMITS.maxArchiveBytes + 1, read: jest.fn() };

    expect(await openArchive(source)).toEqual({ ok: false, error: 'tooLarge' });
    expect(source.read).not.toHaveBeenCalled();
  });

  test('refuses sizes that point past the file as damaged', async () => {
    const zip = await zipOf(photoEntries());
    const second = layout(zip).central[1] ?? 0;
    view(zip).setUint32(second + 20, 1_000_000, true);
    view(zip).setUint32(second + 24, 1_000_000, true);

    expect(await openArchive(sourceOf(zip), { ...ARCHIVE_LIMITS, maxPhotoBytes: 2_000_000 })).toEqual({ ok: false, error: 'damaged' });
  });

  test('refuses two entries over the same bytes (an overlapping zip bomb) as damaged', async () => {
    const zip = await zipOf(photoEntries());
    const { central } = layout(zip);
    const firstOffset = view(zip).getUint32((central[1] ?? 0) + 42, true);
    view(zip).setUint32((central[2] ?? 0) + 42, firstOffset, true);

    expect(await openArchive(sourceOf(zip))).toEqual({ ok: false, error: 'damaged' });
  });

  test('refuses a name listed twice as damaged', async () => {
    const zip = await zipOf([['manifest.json', MANIFEST], [`photos/${G1}/full.webp`, new Uint8Array([1])], [`photos/${G2}/full.webp`, new Uint8Array([2])]]);
    const third = layout(zip).central[2] ?? 0;
    zip.set(ascii(G1), third + 46 + 'photos/'.length);

    expect(await openArchive(sourceOf(zip))).toEqual({ ok: false, error: 'damaged' });
  });

  test('a changed byte fails the read', async () => {
    const zip = await zipOf(photoEntries());
    const result = await openArchive(sourceOf(zip));
    if (!result.ok) throw new Error(result.error);
    const entry = result.archive.entries.get(`photos/${G1}/full.webp`);
    zip[entry?.dataOffset ?? 0] = 99;

    await expect(result.archive.read(`photos/${G1}/full.webp`)).rejects.toBeInstanceOf(ArchiveDamagedError);
  });

  test('a local header that disagrees with the directory fails the read', async () => {
    const zip = await zipOf(photoEntries());
    const result = await openArchive(sourceOf(zip));
    if (!result.ok) throw new Error(result.error);
    const entry = result.archive.entries.get(`photos/${G1}/full.webp`);
    zip[(entry?.headerOffset ?? 0) + 30 + 'photos/'.length] = 'f'.charCodeAt(0);

    await expect(result.archive.read(`photos/${G1}/full.webp`)).rejects.toBeInstanceOf(ArchiveDamagedError);
  });

  test('a read touches only its own entry', async () => {
    const zip = await zipOf(photoEntries());
    const source = sourceOf(zip);
    const result = await openArchive(source);
    if (!result.ok) throw new Error(result.error);
    const entry = result.archive.entries.get(`photos/${G1}/full.webp`);
    source.reads.length = 0;

    await result.archive.read(`photos/${G1}/full.webp`);

    const name = `photos/${G1}/full.webp`;
    expect(source.reads).toEqual([
      [entry?.headerOffset, 30 + name.length],
      [entry?.dataOffset, 4],
    ]);
    expect(entry?.crc).toBe(crc32(new Uint8Array([1, 2, 3, 4])));
  });
});
