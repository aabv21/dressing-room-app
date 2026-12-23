import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 as zlibCrc32 } from 'node:zlib';

import { crc32, ZipWriter, type ZipSink } from '../zipWriter';

const MODIFIED = new Date('2026-12-11T10:20:30Z');

const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);

/** A sink that keeps every chunk, as a file appended to would. */
function memorySink(): ZipSink & { chunks: Uint8Array[]; bytes(): Uint8Array } {
  const chunks: Uint8Array[] = [];
  return {
    chunks,
    write: (bytes) => {
      chunks.push(bytes.slice());
      return Promise.resolve();
    },
    bytes: () => {
      const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
      let at = 0;
      for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
      }
      return out;
    },
  };
}

const u32 = (bytes: Uint8Array, at: number): number => new DataView(bytes.buffer, bytes.byteOffset).getUint32(at, true);
const u16 = (bytes: Uint8Array, at: number): number => new DataView(bytes.buffer, bytes.byteOffset).getUint16(at, true);

describe('crc32', () => {
  test('matches the standard check value', () => {
    expect(crc32(ascii('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  test('matches zlib on a megabyte of random bytes', () => {
    const bytes = new Uint8Array(1024 * 1024).map(() => Math.floor(Math.random() * 256));
    expect(crc32(bytes)).toBe(zlibCrc32(bytes));
  });

  test('continues from a previous value', () => {
    const a = ascii('Dressing ');
    const b = ascii('Room');
    expect(crc32(b, crc32(a))).toBe(crc32(ascii('Dressing Room')));
  });
});

describe('ZipWriter', () => {
  test('writes stored entries, a central directory and the end record', async () => {
    const sink = memorySink();
    const writer = new ZipWriter(sink, MODIFIED);
    await writer.add('manifest.json', ascii('{"formatVersion":2}'));
    await writer.add('photos/a/full.webp', new Uint8Array([1, 2, 3]));
    await writer.finish();
    const zip = sink.bytes();

    expect(u32(zip, 0)).toBe(0x04034b50);
    expect(u16(zip, 8)).toBe(0); // stored
    expect(u32(zip, 14)).toBe(crc32(ascii('{"formatVersion":2}')));
    expect(u32(zip, 18)).toBe(19);
    expect(u32(zip, 22)).toBe(19);
    const end = zip.length - 22;
    expect(u32(zip, end)).toBe(0x06054b50);
    expect(u16(zip, end + 8)).toBe(2);
    expect(u16(zip, end + 10)).toBe(2);
    const directory = u32(zip, end + 16);
    expect(u32(zip, directory)).toBe(0x02014b50);
    expect(directory + u32(zip, end + 12)).toBe(end);
    expect(u16(zip, end + 20)).toBe(0); // no comment
  });

  test('each add writes only that entry, never the earlier ones again', async () => {
    const sink = memorySink();
    const writer = new ZipWriter(sink, MODIFIED);
    const photo = new Uint8Array(4096).fill(7);
    await writer.add('photos/a/full.webp', photo);
    const afterFirst = sink.chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    await writer.add('photos/b/full.webp', photo);
    const secondWrites = sink.chunks.reduce((sum, chunk) => sum + chunk.length, 0) - afterFirst;

    expect(afterFirst).toBe(30 + 'photos/a/full.webp'.length + photo.length);
    expect(secondWrites).toBe(30 + 'photos/b/full.webp'.length + photo.length);
  });

  test('unzip reads the archive back, entry by entry', async () => {
    const sink = memorySink();
    const writer = new ZipWriter(sink, MODIFIED);
    const photo = new Uint8Array(70_000).map((_, i) => (i * 31) % 256);
    await writer.add('manifest.json', ascii('{"formatVersion":2,"garments":[]}'));
    await writer.add('photos/wears/b/thumb.webp', photo);
    await writer.finish();
    const folder = mkdtempSync(join(tmpdir(), 'zip-writer-'));
    try {
      const path = join(folder, 'export.zip');
      writeFileSync(path, sink.bytes());

      expect(() => execFileSync('unzip', ['-t', '-q', path])).not.toThrow();
      expect(execFileSync('unzip', ['-p', path, 'manifest.json']).toString()).toBe('{"formatVersion":2,"garments":[]}');
      expect(new Uint8Array(execFileSync('unzip', ['-p', path, 'photos/wears/b/thumb.webp']))).toEqual(photo);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('stamps the export time on every entry', async () => {
    const sink = memorySink();
    const writer = new ZipWriter(sink, MODIFIED);
    await writer.add('manifest.json', ascii('{}'));
    const zip = sink.bytes();
    // DOS time: hours << 11 | minutes << 5 | seconds / 2; date: (year - 1980) << 9 | month << 5 | day.
    expect(u16(zip, 10)).toBe((10 << 11) | (20 << 5) | 15);
    expect(u16(zip, 12)).toBe(((2026 - 1980) << 9) | (12 << 5) | 11);
  });

  test('refuses a duplicate name, a non-ASCII name and an add after finish', async () => {
    const writer = new ZipWriter(memorySink(), MODIFIED);
    await writer.add('manifest.json', ascii('{}'));
    await expect(writer.add('manifest.json', ascii('{}'))).rejects.toThrow('duplicate');
    await expect(writer.add('photos/ñ.webp', ascii('x'))).rejects.toThrow('name');
    await writer.finish();
    await expect(writer.add('photos/a/full.webp', ascii('x'))).rejects.toThrow('finished');
  });
});
