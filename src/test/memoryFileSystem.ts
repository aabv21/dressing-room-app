// An in-memory stand-in for the parts of expo-file-system the export and import use: files, folders,
// handles and downloads. A suite mocks the module with `memoryFileSystem()` and inspects `mockFs`.

export type MemoryFs = {
  files: Map<string, Uint8Array>;
  dirs: Set<string>;
  /** What each URL downloads: its bytes, or an Error to reject with. */
  remote: Map<string, Uint8Array | Error>;
  openHandles: number;
  reads: [number, number][];
  /** Each file's `lastModified` (ms since the epoch); a file without one reads null. */
  modified: Map<string, number>;
  /** A download of one of these URLs waits for its promise before it writes; `downloading` lists every one started. */
  gates: Map<string, Promise<void>>;
  downloading: string[];
};

export const mockFs: MemoryFs = {
  files: new Map(),
  dirs: new Set(),
  remote: new Map(),
  openHandles: 0,
  reads: [],
  modified: new Map(),
  gates: new Map(),
  downloading: [],
};

export function resetMemoryFs(): void {
  mockFs.files.clear();
  mockFs.dirs.clear();
  mockFs.remote.clear();
  mockFs.openHandles = 0;
  mockFs.reads.length = 0;
  mockFs.modified.clear();
  mockFs.gates.clear();
  mockFs.downloading.length = 0;
}

type Part = string | { uri: string };
const join = (parts: Part[]): string => parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');

class MemoryDirectory {
  readonly uri: string;
  constructor(...parts: Part[]) {
    this.uri = join(parts);
  }
  get exists(): boolean {
    return mockFs.dirs.has(this.uri);
  }
  create(): void {
    mockFs.dirs.add(this.uri);
  }
  delete(): void {
    if (!this.exists) throw new Error(`no directory ${this.uri}`);
    mockFs.dirs.delete(this.uri);
    for (const uri of [...mockFs.files.keys()]) if (uri.startsWith(`${this.uri}/`)) mockFs.files.delete(uri);
  }
  list(): (MemoryFile | MemoryDirectory)[] {
    const children = [...mockFs.files.keys()].filter((uri) => uri.slice(0, uri.lastIndexOf('/')) === this.uri).map((uri) => new MemoryFile(uri));
    const folders = [...mockFs.dirs].filter((uri) => uri.slice(0, uri.lastIndexOf('/')) === this.uri).map((uri) => new MemoryDirectory(uri));
    return [...children, ...folders];
  }
}

class MemoryHandle {
  offset: number | null = 0;
  private readonly uri: string;
  constructor(uri: string) {
    this.uri = uri;
    mockFs.openHandles += 1;
  }
  get size(): number | null {
    return this.offset === null ? null : (mockFs.files.get(this.uri)?.length ?? 0);
  }
  readBytes(length: number): Promise<Uint8Array> {
    if (this.offset === null) return Promise.reject(new Error('closed'));
    const start = this.offset;
    mockFs.reads.push([start, length]);
    const bytes = (mockFs.files.get(this.uri) ?? new Uint8Array()).slice(start, start + length);
    // Settles a tick later, so overlapping reads on one handle would interleave if not serialized.
    return new Promise((resolve) =>
      setTimeout(() => {
        this.offset = start + bytes.length;
        resolve(bytes);
      }, 0),
    );
  }
  writeBytes(bytes: Uint8Array): Promise<void> {
    if (this.offset === null) return Promise.reject(new Error('closed'));
    const current = mockFs.files.get(this.uri) ?? new Uint8Array();
    const next = new Uint8Array(Math.max(current.length, this.offset + bytes.length));
    next.set(current);
    next.set(bytes, this.offset);
    mockFs.files.set(this.uri, next);
    this.offset += bytes.length;
    return Promise.resolve();
  }
  close(): void {
    if (this.offset !== null) mockFs.openHandles -= 1;
    this.offset = null;
  }
}

class MemoryFile {
  uri: string;
  constructor(...parts: Part[]) {
    this.uri = join(parts);
  }
  get name(): string {
    return this.uri.slice(this.uri.lastIndexOf('/') + 1);
  }
  get exists(): boolean {
    return mockFs.files.has(this.uri);
  }
  get size(): number {
    return mockFs.files.get(this.uri)?.length ?? 0;
  }
  get lastModified(): number | null {
    return mockFs.modified.get(this.uri) ?? null;
  }
  create(): void {
    mockFs.files.set(this.uri, new Uint8Array());
  }
  delete(): void {
    if (!this.exists) throw new Error(`no file ${this.uri}`);
    mockFs.files.delete(this.uri);
  }
  write(content: string | Uint8Array): Promise<void> {
    mockFs.files.set(this.uri, typeof content === 'string' ? new TextEncoder().encode(content) : content.slice());
    return Promise.resolve();
  }
  text(): Promise<string> {
    const bytes = mockFs.files.get(this.uri);
    return bytes === undefined ? Promise.reject(new Error(`no file ${this.uri}`)) : Promise.resolve(Buffer.from(bytes).toString('utf8'));
  }
  bytes(): Promise<Uint8Array> {
    const bytes = mockFs.files.get(this.uri);
    return bytes === undefined ? Promise.reject(new Error(`no file ${this.uri}`)) : Promise.resolve(bytes.slice());
  }
  open(): MemoryHandle {
    if (!this.exists) throw new Error(`no file ${this.uri}`);
    return new MemoryHandle(this.uri);
  }
  /** Moves the file to `newName` beside it, replacing nothing (expo-file-system refuses an existing target). */
  rename(newName: string): void {
    const bytes = mockFs.files.get(this.uri);
    if (bytes === undefined) throw new Error(`no file ${this.uri}`);
    const target = `${this.uri.slice(0, this.uri.lastIndexOf('/'))}/${newName}`;
    if (mockFs.files.has(target)) throw new Error(`file exists ${target}`);
    mockFs.files.delete(this.uri);
    mockFs.files.set(target, bytes);
    this.uri = target;
  }
  static async downloadFileAsync(url: string, destination: MemoryFile, options?: { idempotent?: boolean }): Promise<MemoryFile> {
    mockFs.downloading.push(url);
    await mockFs.gates.get(url);
    const body = mockFs.remote.get(url);
    if (body === undefined || body instanceof Error) throw body ?? new Error(`UnableToDownload 404 ${url}`);
    if (destination.exists && options?.idempotent !== true) throw new Error('DestinationAlreadyExists');
    mockFs.files.set(destination.uri, body.slice());
    return destination;
  }
}

/** The module, for `jest.mock('expo-file-system', () => jest.requireActual<…>('…/memoryFileSystem').memoryFileSystem())`. */
export function memoryFileSystem(): Record<string, unknown> {
  return {
    File: MemoryFile,
    Directory: MemoryDirectory,
    FileMode: { ReadOnly: 'r', ReadWrite: 'rw', WriteOnly: 'w', Append: 'wa', Truncate: 'wt' },
    Paths: { cache: new MemoryDirectory('file:///cache'), document: new MemoryDirectory('file:///document') },
  };
}
