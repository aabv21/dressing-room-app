// The export's ZIP writer: stored (uncompressed) entries appended to a sink as they come, so a closet's
// photos never sit in memory together (docs/architecture.md#exporting-and-importing-a-closet).

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** The ZIP (IEEE) CRC-32; `previous` continues a running value over a later chunk. */
export function crc32(bytes: Uint8Array, previous = 0): number {
  let crc = ~previous >>> 0;
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return ~crc >>> 0;
}

export type ZipSink = { write(bytes: Uint8Array): Promise<void> };

export const LOCAL_HEADER = 0x04034b50;
export const CENTRAL_HEADER = 0x02014b50;
export const END_RECORD = 0x06054b50;
export const LOCAL_HEADER_SIZE = 30;
export const CENTRAL_HEADER_SIZE = 46;
export const END_RECORD_SIZE = 22;
/** "2.0": the version every header states, and the only one the reader takes. */
export const ZIP_VERSION = 20;

const MAX_ENTRIES = 0xffff;
const MAX_SIZE = 0xffffffff;
const ASCII_NAME = /^[\x21-\x7e]{1,255}$/;

type Written = { name: Uint8Array; crc: number; size: number; offset: number };

function dosTime(date: Date): { time: number; date: number } {
  return {
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2),
    date: ((date.getUTCFullYear() - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
  };
}

/** Appends stored entries, then `finish` writes the central directory and the end record (no ZIP64, no comment). */
export class ZipWriter {
  readonly #sink: ZipSink;
  readonly #stamp: { time: number; date: number };
  readonly #entries: Written[] = [];
  readonly #names = new Set<string>();
  #offset = 0;
  #finished = false;

  constructor(sink: ZipSink, modified: Date) {
    this.#sink = sink;
    this.#stamp = dosTime(modified);
  }

  async add(name: string, data: Uint8Array): Promise<void> {
    if (this.#finished) throw new Error('zip: already finished');
    if (!ASCII_NAME.test(name)) throw new Error('zip: unsupported entry name');
    if (this.#names.has(name)) throw new Error('zip: duplicate entry');
    if (this.#entries.length >= MAX_ENTRIES || data.length > MAX_SIZE || this.#offset > MAX_SIZE) throw new Error('zip: too large');
    const entry: Written = { name: new TextEncoder().encode(name), crc: crc32(data), size: data.length, offset: this.#offset };
    const header = new Uint8Array(LOCAL_HEADER_SIZE + entry.name.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, LOCAL_HEADER, true);
    view.setUint16(4, ZIP_VERSION, true);
    this.#fields(view, 6, entry);
    view.setUint16(26, entry.name.length, true);
    header.set(entry.name, LOCAL_HEADER_SIZE);
    this.#names.add(name);
    this.#entries.push(entry);
    this.#offset += header.length + data.length;
    await this.#sink.write(header);
    await this.#sink.write(data);
  }

  async finish(): Promise<void> {
    if (this.#finished) throw new Error('zip: already finished');
    this.#finished = true;
    const size = this.#entries.reduce((sum, entry) => sum + CENTRAL_HEADER_SIZE + entry.name.length, 0);
    const directory = new Uint8Array(size + END_RECORD_SIZE);
    const view = new DataView(directory.buffer);
    let at = 0;
    for (const entry of this.#entries) {
      view.setUint32(at, CENTRAL_HEADER, true);
      view.setUint16(at + 4, ZIP_VERSION, true);
      view.setUint16(at + 6, ZIP_VERSION, true);
      this.#fields(view, at + 8, entry);
      view.setUint16(at + 28, entry.name.length, true);
      view.setUint32(at + 42, entry.offset, true);
      directory.set(entry.name, at + CENTRAL_HEADER_SIZE);
      at += CENTRAL_HEADER_SIZE + entry.name.length;
    }
    view.setUint32(at, END_RECORD, true);
    view.setUint16(at + 8, this.#entries.length, true);
    view.setUint16(at + 10, this.#entries.length, true);
    view.setUint32(at + 12, size, true);
    view.setUint32(at + 16, this.#offset, true);
    await this.#sink.write(directory);
  }

  /** Flags, method, time, date, CRC and both sizes: the same 20 bytes in both headers. */
  #fields(view: DataView, at: number, entry: Written): void {
    view.setUint16(at, 0, true);
    view.setUint16(at + 2, 0, true);
    view.setUint16(at + 4, this.#stamp.time, true);
    view.setUint16(at + 6, this.#stamp.date, true);
    view.setUint32(at + 8, entry.crc, true);
    view.setUint32(at + 12, entry.size, true);
    view.setUint32(at + 16, entry.size, true);
  }
}
