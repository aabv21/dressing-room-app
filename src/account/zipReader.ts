// The import's ZIP reader. The file comes from outside the app, so it takes only what the writer makes:
// stored entries with whitelisted names, within size limits (docs/red-team.md#closet-import).

import { isEntryName, MANIFEST_NAME } from './archiveManifest';
import {
  CENTRAL_HEADER,
  CENTRAL_HEADER_SIZE,
  crc32,
  END_RECORD,
  END_RECORD_SIZE,
  LOCAL_HEADER,
  LOCAL_HEADER_SIZE,
  ZIP_VERSION,
} from './zipWriter';

/** The file, read by byte range: the reader never asks for more than one entry at a time. */
export type RandomAccess = { size: number; read(offset: number, length: number): Promise<Uint8Array> };

export type ArchiveError = 'notExport' | 'unsupported' | 'unsafeName' | 'tooLarge' | 'damaged';

/** The bucket's own 2 MiB caps a photo; 10,000 garments' worth of rows fit the manifest's 16 MiB many times over. */
export const ARCHIVE_LIMITS = {
  maxArchiveBytes: 2 * 1024 ** 3,
  maxEntries: 20_001,
  maxManifestBytes: 16 * 1024 ** 2,
  maxPhotoBytes: 2 * 1024 ** 2,
};

export type ZipEntry = { name: string; headerOffset: number; dataOffset: number; size: number; crc: number };

export type Archive = {
  entries: ReadonlyMap<string, ZipEntry>;
  /** Null for a name the archive doesn't hold; throws `ArchiveDamagedError` when its bytes don't check out. */
  read(name: string): Promise<Uint8Array | null>;
};

export class ArchiveDamagedError extends Error {
  constructor() {
    super('archive entry is damaged');
    this.name = 'ArchiveDamagedError';
  }
}

type Opened = { ok: true; archive: Archive } | { ok: false; error: ArchiveError };

const UNSAFE_NAME = /(^|\/)\.\.(\/|$)|^\/|\\|^[A-Za-z]:|\0/;

const viewOf = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

class Refused extends Error {
  readonly reason: ArchiveError;
  constructor(reason: ArchiveError) {
    super(reason);
    this.reason = reason;
  }
}

/** One central record's fields, checked against the format; advances past it. */
function centralEntry(directory: Uint8Array, at: number, limits: typeof ARCHIVE_LIMITS): { entry: ZipEntry; next: number } {
  const view = viewOf(directory);
  if (at + CENTRAL_HEADER_SIZE > directory.length || view.getUint32(at, true) !== CENTRAL_HEADER) throw new Refused('damaged');
  const flags = view.getUint16(at + 8, true);
  const method = view.getUint16(at + 10, true);
  const crc = view.getUint32(at + 16, true);
  const packed = view.getUint32(at + 20, true);
  const size = view.getUint32(at + 24, true);
  const nameLength = view.getUint16(at + 28, true);
  const extraLength = view.getUint16(at + 30, true);
  const commentLength = view.getUint16(at + 32, true);
  const disk = view.getUint16(at + 34, true);
  const headerOffset = view.getUint32(at + 42, true);
  if (view.getUint16(at + 6, true) > ZIP_VERSION || flags !== 0 || method !== 0 || packed !== size) throw new Refused('unsupported');
  if (extraLength !== 0 || commentLength !== 0 || disk !== 0) throw new Refused('unsupported');
  if (at + CENTRAL_HEADER_SIZE + nameLength > directory.length) throw new Refused('damaged');
  const name = String.fromCharCode(...directory.subarray(at + CENTRAL_HEADER_SIZE, at + CENTRAL_HEADER_SIZE + nameLength));
  if (UNSAFE_NAME.test(name)) throw new Refused('unsafeName');
  if (!isEntryName(name)) throw new Refused('unsupported');
  if (size > (name === MANIFEST_NAME ? limits.maxManifestBytes : limits.maxPhotoBytes)) throw new Refused('tooLarge');
  const dataOffset = headerOffset + LOCAL_HEADER_SIZE + nameLength;
  return { entry: { name, headerOffset, dataOffset, size, crc }, next: at + CENTRAL_HEADER_SIZE + nameLength };
}

/** Every entry, each inside the file before the directory and none overlapping another. */
function entriesOf(directory: Uint8Array, count: number, directoryOffset: number, limits: typeof ARCHIVE_LIMITS): Map<string, ZipEntry> {
  const entries = new Map<string, ZipEntry>();
  let at = 0;
  for (let i = 0; i < count; i += 1) {
    const { entry, next } = centralEntry(directory, at, limits);
    if (entries.has(entry.name)) throw new Refused('damaged');
    entries.set(entry.name, entry);
    at = next;
  }
  if (at !== directory.length) throw new Refused('damaged');
  let end = 0;
  for (const entry of [...entries.values()].sort((a, b) => a.headerOffset - b.headerOffset)) {
    if (entry.headerOffset < end) throw new Refused('damaged');
    end = entry.dataOffset + entry.size;
  }
  if (end > directoryOffset) throw new Refused('damaged');
  if (!entries.has(MANIFEST_NAME)) throw new Refused('notExport');
  return entries;
}

/** Reads one entry: its local header must repeat the directory's record, and its bytes its CRC. */
async function readEntry(source: RandomAccess, entry: ZipEntry): Promise<Uint8Array> {
  const nameLength = entry.dataOffset - entry.headerOffset - LOCAL_HEADER_SIZE;
  const header = await source.read(entry.headerOffset, LOCAL_HEADER_SIZE + nameLength);
  const view = viewOf(header);
  const name = String.fromCharCode(...header.subarray(LOCAL_HEADER_SIZE));
  const matches =
    header.length === LOCAL_HEADER_SIZE + nameLength &&
    view.getUint32(0, true) === LOCAL_HEADER &&
    view.getUint16(4, true) <= ZIP_VERSION &&
    view.getUint16(6, true) === 0 &&
    view.getUint16(8, true) === 0 &&
    view.getUint32(14, true) === entry.crc &&
    view.getUint32(18, true) === entry.size &&
    view.getUint32(22, true) === entry.size &&
    view.getUint16(26, true) === nameLength &&
    view.getUint16(28, true) === 0 &&
    name === entry.name;
  if (!matches) throw new ArchiveDamagedError();
  const data = await source.read(entry.dataOffset, entry.size);
  if (data.length !== entry.size || crc32(data) !== entry.crc) throw new ArchiveDamagedError();
  return data;
}

/** Reads the end record and the central directory, and refuses anything the export writer wouldn't make. */
export async function openArchive(source: RandomAccess, limits: typeof ARCHIVE_LIMITS = ARCHIVE_LIMITS): Promise<Opened> {
  if (source.size > limits.maxArchiveBytes) return { ok: false, error: 'tooLarge' };
  if (source.size < END_RECORD_SIZE) return { ok: false, error: 'notExport' };
  const directoryEnd = source.size - END_RECORD_SIZE;
  const end = viewOf(await source.read(directoryEnd, END_RECORD_SIZE));
  // No comment is ever written, so the end record is always the file's last 22 bytes.
  if (end.byteLength !== END_RECORD_SIZE || end.getUint32(0, true) !== END_RECORD) return { ok: false, error: 'notExport' };
  const count = end.getUint16(10, true);
  const directorySize = end.getUint32(12, true);
  const directoryOffset = end.getUint32(16, true);
  if (end.getUint16(4, true) !== 0 || end.getUint16(6, true) !== 0 || end.getUint16(8, true) !== count) return { ok: false, error: 'unsupported' };
  if (count > limits.maxEntries) return { ok: false, error: 'tooLarge' };
  if (directoryOffset + directorySize !== directoryEnd || directorySize > count * (CENTRAL_HEADER_SIZE + 255)) {
    return { ok: false, error: 'damaged' };
  }
  let entries: Map<string, ZipEntry>;
  try {
    entries = entriesOf(await source.read(directoryOffset, directorySize), count, directoryOffset, limits);
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.reason };
    throw error;
  }
  return {
    ok: true,
    archive: {
      entries,
      read: async (name) => {
        const entry = entries.get(name);
        return entry === undefined ? null : readEntry(source, entry);
      },
    },
  };
}
