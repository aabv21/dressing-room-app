import type { QueueItem } from '../queueStore';

// `queueStore.ts` opens its SQLite database and creates its table at import time, so every test
// mocks expo-sqlite/expo-file-system/expo-crypto first and re-imports the module fresh (same
// pattern as `cutout.test.ts`).

type Row = Record<string, string | number | null>;

/** A tiny in-memory stand-in for expo-sqlite's synchronous API, enough for one fixed-shape table. */
function createFakeDatabase(): {
  execSync: jest.Mock;
  runSync: jest.Mock;
  getAllSync: jest.Mock;
  getFirstSync: jest.Mock;
  rows: Map<string, Row>;
} {
  const rows = new Map<string, Row>();

  const execSync = jest.fn();

  const runSync = jest.fn((source: string, params: readonly (string | number | null)[]) => {
    if (source.startsWith('INSERT INTO upload_queue')) {
      const [
        garmentId,
        userId,
        replace,
        sourceUri,
        stage,
        fullUri,
        thumbUri,
        attempts,
        nextAttemptAt,
        failed,
        createdAt,
        details,
        cutOut,
      ] = params;
      rows.set(garmentId as string, {
        garment_id: garmentId as string,
        user_id: userId as string,
        replace: replace as number,
        source_uri: sourceUri as string,
        stage: stage as string,
        full_uri: fullUri as string | null,
        thumb_uri: thumbUri as string | null,
        attempts: attempts as number,
        next_attempt_at: nextAttemptAt as number,
        failed: failed as number,
        created_at: createdAt as number,
        details: details ?? null,
        cut_out: cutOut ?? null,
      });
      return { changes: 1, lastInsertRowId: 0 };
    }
    if (source.startsWith('UPDATE upload_queue SET') && source.includes('"replace" = ?')) {
      // saveItem: conditional on garment_id AND source_uri, so a stale snapshot from a worker
      // that lost a replacement race affects zero rows instead of clobbering the new one.
      const [userId, replace, stage, fullUri, thumbUri, attempts, nextAttemptAt, failed, createdAt, garmentId, sourceUri] =
        params;
      const row = rows.get(garmentId as string);
      if (row === undefined || row['source_uri'] !== sourceUri) {
        return { changes: 0, lastInsertRowId: 0 };
      }
      row['user_id'] = userId as string;
      row['replace'] = replace as number;
      row['stage'] = stage as string;
      row['full_uri'] = fullUri as string | null;
      row['thumb_uri'] = thumbUri as string | null;
      row['attempts'] = attempts as number;
      row['next_attempt_at'] = nextAttemptAt as number;
      row['failed'] = failed as number;
      row['created_at'] = createdAt as number;
      return { changes: 1, lastInsertRowId: 0 };
    }
    if (source.startsWith('DELETE FROM upload_queue WHERE garment_id = ? AND source_uri')) {
      const [garmentId, sourceUri] = params;
      const row = rows.get(garmentId as string);
      if (row === undefined || row['source_uri'] !== sourceUri) {
        return { changes: 0, lastInsertRowId: 0 };
      }
      rows.delete(garmentId as string);
      return { changes: 1, lastInsertRowId: 0 };
    }
    if (source.startsWith('UPDATE upload_queue SET failed')) {
      const [userId] = params;
      let changes = 0;
      for (const row of rows.values()) {
        if (row['user_id'] === userId) {
          row['failed'] = 0;
          row['attempts'] = 0;
          row['next_attempt_at'] = 0;
          changes += 1;
        }
      }
      return { changes, lastInsertRowId: 0 };
    }
    throw new Error(`fake database: unhandled runSync source: ${source}`);
  });

  const getAllSync = jest.fn((source: string, params: readonly (string | number | null)[]) => {
    if (source.startsWith('PRAGMA table_info(upload_queue)')) {
      return mockColumns.map((name) => ({ name }));
    }
    if (source.startsWith('SELECT * FROM upload_queue WHERE user_id')) {
      const [userId] = params;
      return [...rows.values()]
        .filter((row) => row['user_id'] === userId)
        .sort((a, b) => (a['created_at'] as number) - (b['created_at'] as number));
    }
    throw new Error(`fake database: unhandled getAllSync source: ${source}`);
  });

  const getFirstSync = jest.fn((source: string, params: readonly (string | number | null)[]) => {
    if (source.startsWith('SELECT name FROM sqlite_master')) {
      return mockTableExisted ? { name: 'upload_queue' } : null;
    }
    if (source.startsWith('PRAGMA user_version')) {
      return { user_version: mockVersion };
    }
    if (source.startsWith('SELECT * FROM upload_queue WHERE garment_id')) {
      const [garmentId] = params;
      return rows.get(garmentId as string) ?? null;
    }
    throw new Error(`fake database: unhandled getFirstSync source: ${source}`);
  });

  return { execSync, runSync, getAllSync, getFirstSync, rows };
}

type FakeFile = {
  uri: string;
  exists: boolean;
};

// Named with a `mock` prefix so jest.mock()'s module factory (below) is allowed to close over it.
/** Tracks every file the fake filesystem knows about, keyed by `file://` URI. */
const mockFiles = new Map<string, FakeFile>();

// Tracks every directory the fake filesystem has created, so a second `create()` call on the same
// path reproduces expo-file-system 58's real behavior: it throws unless `idempotent: true` (see
// `copyIntoUploads` in queueStore.ts, and the "already exists" tests below).
const mockDirectories = new Set<string>();

/** Makes the next writes fail, like a full disk. */
const mockFailWrites = { current: false };

function registerSourceFile(uri: string): void {
  mockFiles.set(uri, { uri, exists: true });
}

jest.mock('expo-file-system', () => {
  class FakeFile {
    uri: string;
    constructor(...parts: unknown[]) {
      const first = parts[0];
      if (typeof first === 'object' && first !== null && 'uri' in first) {
        const base = (first as { uri: string }).uri;
        const rest = parts.slice(1) as string[];
        this.uri = [base, ...rest].join('/');
      } else {
        this.uri = parts.join('/');
      }
    }
    get exists(): boolean {
      return mockFiles.get(this.uri)?.exists ?? false;
    }
    copySync(destination: FakeFile): void {
      const source = mockFiles.get(this.uri);
      if (source === undefined || !source.exists) {
        throw new Error(`fake file-system: copySync source missing: ${this.uri}`);
      }
      mockFiles.set(destination.uri, { uri: destination.uri, exists: true });
    }
    delete(): void {
      const entry = mockFiles.get(this.uri);
      if (entry === undefined || !entry.exists) {
        throw new Error(`fake file-system: delete on missing file: ${this.uri}`);
      }
      mockFiles.delete(this.uri);
    }
    write(): Promise<void> {
      if (mockFailWrites.current) return Promise.reject(new Error('fake file-system: disk full'));
      mockFiles.set(this.uri, { uri: this.uri, exists: true });
      return Promise.resolve();
    }
  }

  class FakeDirectory {
    uri: string;
    constructor(...parts: unknown[]) {
      const first = parts[0];
      if (typeof first === 'object' && first !== null && 'uri' in first) {
        const base = (first as { uri: string }).uri;
        const rest = parts.slice(1) as string[];
        this.uri = [base, ...rest].join('/');
      } else {
        this.uri = parts.join('/');
      }
    }
    create(options?: { idempotent?: boolean }): void {
      if (mockDirectories.has(this.uri) && options?.idempotent !== true) {
        throw new Error(`fake file-system: directory already exists: ${this.uri}`);
      }
      mockDirectories.add(this.uri);
    }
  }

  return {
    File: FakeFile,
    Directory: FakeDirectory,
    Paths: {
      document: { uri: 'file:///document' },
      extname: (path: string) => {
        const match = /\.[^./]+$/.exec(path);
        return match ? match[0] : '';
      },
    },
  };
});

let mockNextUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => {
    mockNextUuid += 1;
    return `uuid-${String(mockNextUuid)}`;
  }),
}));

let mockDb: ReturnType<typeof createFakeDatabase>;
jest.mock('expo-sqlite', () => ({
  openDatabaseSync: jest.fn(() => mockDb),
}));

// Whether `upload_queue` already exists when the module opens the database (an older install), its
// `PRAGMA user_version` and its columns.
let mockTableExisted = false;
let mockVersion = 0;
const V1_COLUMNS = ['garment_id', 'user_id', 'replace', 'source_uri', 'stage', 'full_uri', 'thumb_uri', 'attempts', 'next_attempt_at', 'failed', 'created_at'];
let mockColumns: string[] = V1_COLUMNS;

async function loadQueueStore(): Promise<typeof import('../queueStore')> {
  jest.resetModules();
  mockDb = createFakeDatabase();
  mockFiles.clear();
  mockDirectories.clear();
  mockNextUuid = 0;
  return import('../queueStore');
}

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(1_700_000_000_000);
  mockFailWrites.current = false;
  mockTableExisted = false;
  mockVersion = 0;
  mockColumns = V1_COLUMNS;
});

afterEach(() => {
  jest.useRealTimers();
});

test('enqueuePhotos returns items in order, captured, copied under uploads/', async () => {
  const { enqueuePhotos, listQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');
  registerSourceFile('file:///cache/b.heic');

  const { items: enqueued, failed } = enqueuePhotos('user-1', ['file:///cache/a.jpg', 'file:///cache/b.heic']);

  expect(failed).toBe(0);
  expect(enqueued).toHaveLength(2);
  const listed = listQueue('user-1');
  expect(listed).toHaveLength(2);
  expect(listed.map((item) => item.garmentId)).toEqual(enqueued.map((item) => item.garmentId));
  for (const item of listed) {
    expect(item.stage).toBe('captured');
    expect(item.userId).toBe('user-1');
    expect(item.replace).toBe(false);
    expect(item.sourceUri).toContain('/uploads/');
    expect(item.sourceUri).toContain(item.garmentId);
  }
});

test('a burst keeps its order: each photo is created one millisecond after the previous one', async () => {
  const { enqueuePhotos } = await loadQueueStore();
  jest.spyOn(Date, 'now').mockReturnValue(1_000);
  for (const uri of ['file:///cache/a.jpg', 'file:///cache/b.jpg', 'file:///cache/c.jpg']) registerSourceFile(uri);

  const { items } = enqueuePhotos('user-1', ['file:///cache/a.jpg', 'file:///cache/b.jpg', 'file:///cache/c.jpg']);

  expect(items.map((item) => item.createdAt)).toEqual([1_000, 1_001, 1_002]);
  jest.mocked(Date.now).mockRestore();
});

test('a copy failure mid-batch enqueues the other photos and reports the one', async () => {
  const { enqueuePhotos, listQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');
  registerSourceFile('file:///cache/c.jpg');

  const { items, failed } = enqueuePhotos('user-1', ['file:///cache/a.jpg', 'file:///cache/gone.jpg', 'file:///cache/c.jpg']);

  expect(failed).toBe(1);
  expect(items).toHaveLength(2);
  expect(listQueue('user-1')).toHaveLength(2);
});

test('the queue DB is versioned and checks its stage and flags', async () => {
  await loadQueueStore();
  const sql = mockDb.execSync.mock.calls.map(([source]) => String(source)).join('\n');

  expect(sql).toContain("CHECK (stage IN ('captured', 'prepared', 'uploaded'))");
  expect(sql).toContain('CHECK ("replace" IN (0, 1))');
  expect(sql).toContain('CHECK (failed IN (0, 1))');
  expect(sql).toContain('details TEXT');
  expect(sql).toContain('cut_out INTEGER NOT NULL DEFAULT 1 CHECK (cut_out IN (0, 1))');
  expect(sql).toContain('PRAGMA user_version = 3');
  expect(sql).not.toContain('ALTER TABLE');
});

test('a version 1 queue gains both columns and version 3; the photos it holds still read, without details, still cut out', async () => {
  mockTableExisted = true;
  mockVersion = 1;
  const { listQueue } = await loadQueueStore();
  const sql = mockDb.execSync.mock.calls.map(([source]) => String(source)).join('\n');
  expect(sql).toContain('ALTER TABLE upload_queue ADD COLUMN details TEXT');
  expect(sql).toContain('ALTER TABLE upload_queue ADD COLUMN cut_out INTEGER NOT NULL DEFAULT 1 CHECK (cut_out IN (0, 1))');
  expect(sql).toContain('PRAGMA user_version = 3');

  mockDb.rows.set('g-old', {
    garment_id: 'g-old',
    user_id: 'user-1',
    replace: 0,
    source_uri: 'file:///document/uploads/g-old-source.jpg',
    stage: 'prepared',
    full_uri: 'file:///document/uploads/full.webp',
    thumb_uri: 'file:///document/uploads/thumb.webp',
    attempts: 1,
    next_attempt_at: 0,
    failed: 0,
    created_at: 1,
  });
  expect(listQueue('user-1')).toEqual([expect.objectContaining({ garmentId: 'g-old', stage: 'prepared', details: null, cutOut: true })]);
});

test('a version 2 queue gains cut_out and version 3; the photos it holds still cut out', async () => {
  mockTableExisted = true;
  mockVersion = 2;
  mockColumns = [...V1_COLUMNS, 'details'];
  const { listQueue } = await loadQueueStore();
  const sql = mockDb.execSync.mock.calls.map(([source]) => String(source)).join('\n');
  expect(sql).not.toContain('ADD COLUMN details');
  expect(sql).toContain('ALTER TABLE upload_queue ADD COLUMN cut_out INTEGER NOT NULL DEFAULT 1 CHECK (cut_out IN (0, 1))');
  expect(sql).toContain('PRAGMA user_version = 3');

  mockDb.rows.set('g-v2', {
    garment_id: 'g-v2',
    user_id: 'user-1',
    replace: 1,
    source_uri: 'file:///document/uploads/g-v2-source.jpg',
    stage: 'captured',
    full_uri: null,
    thumb_uri: null,
    attempts: 0,
    next_attempt_at: 0,
    failed: 0,
    created_at: 1,
    details: null,
  });
  expect(listQueue('user-1')).toEqual([expect.objectContaining({ garmentId: 'g-v2', cutOut: true })]);
});

test('a queue that already has the columns is neither altered nor stamped again', async () => {
  mockTableExisted = true;
  mockVersion = 3;
  mockColumns = [...V1_COLUMNS, 'details', 'cut_out'];
  await loadQueueStore();
  const sql = mockDb.execSync.mock.calls.map(([source]) => String(source)).join('\n');
  expect(sql).not.toContain('ALTER TABLE');
  expect(sql).not.toContain('PRAGMA user_version');
});

test('each photo keeps the details it was queued with', async () => {
  const { enqueuePhotos, listQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/link.jpg');
  registerSourceFile('file:///cache/shot.jpg');
  const details = { price: 129900, currency: 'COP', brand: 'Acme', notes: 'Linen shirt · Navy', attributes: null };

  enqueuePhotos('user-1', ['file:///cache/link.jpg'], details);
  enqueuePhotos('user-1', ['file:///cache/shot.jpg']);

  expect(listQueue('user-1').map((item) => item.details)).toEqual([details, null]);
});

test('details stored in a shape this version can\'t read are dropped, not the photo', async () => {
  const { listQueue } = await loadQueueStore();
  mockDb.rows.set('g-odd', {
    garment_id: 'g-odd',
    user_id: 'user-1',
    replace: 0,
    source_uri: 'file:///document/uploads/g-odd-source.jpg',
    stage: 'captured',
    full_uri: null,
    thumb_uri: null,
    attempts: 0,
    next_attempt_at: 0,
    failed: 0,
    created_at: 1,
    details: '{"price": "lots"',
  });
  expect(listQueue('user-1')).toEqual([expect.objectContaining({ garmentId: 'g-odd', details: null })]);
});

test('a table from before version 1 gains the columns but is left unstamped, so a later migration sees its real version', async () => {
  mockTableExisted = true;
  await loadQueueStore();
  const sql = mockDb.execSync.mock.calls.map(([source]) => String(source)).join('\n');

  expect(sql).toContain('ALTER TABLE upload_queue ADD COLUMN details TEXT');
  expect(sql).toContain('ALTER TABLE upload_queue ADD COLUMN cut_out');
  expect(sql).not.toContain('PRAGMA user_version');
});

test('enqueuing a second batch does not fail on the already-created uploads/ directory', async () => {
  // Regression: expo-file-system's Directory.create() throws "already exists" on a second
  // call unless `idempotent: true` — the fake Directory above reproduces that, so this would have
  // failed before copyIntoUploads passed `idempotent: true` instead of `overwrite: false`.
  const { enqueuePhotos, listQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');
  registerSourceFile('file:///cache/b.jpg');

  enqueuePhotos('user-1', ['file:///cache/a.jpg']);
  expect(() => {
    enqueuePhotos('user-1', ['file:///cache/b.jpg']);
  }).not.toThrow();

  expect(listQueue('user-1')).toHaveLength(2);
});

test("enqueuePrepared queues an imported garment's photos as prepared, so the queue only uploads them", async () => {
  const { enqueuePrepared, listQueue } = await loadQueueStore();

  const item = await enqueuePrepared('user-1', 'garment-7', { full: new Uint8Array([1]), thumb: new Uint8Array([2]) });

  expect(item).toMatchObject({ garmentId: 'garment-7', userId: 'user-1', stage: 'prepared', replace: true, failed: false, attempts: 0, details: null });
  expect(item.fullUri).toMatch(/^file:\/\/\/document\/uploads\/garment-7-.*-full\.webp$/);
  expect(item.thumbUri).toMatch(/^file:\/\/\/document\/uploads\/garment-7-.*-thumb\.webp$/);
  expect(item.sourceUri).toBe(item.fullUri);
  expect(mockFiles.has(item.fullUri ?? '')).toBe(true);
  expect(mockFiles.has(item.thumbUri ?? '')).toBe(true);
  expect(listQueue('user-1')).toEqual([item]);
});

test('enqueuePrepared queues nothing and leaves no file when a photo cannot be written', async () => {
  const { enqueuePrepared, listQueue } = await loadQueueStore();
  mockFailWrites.current = true;

  await expect(enqueuePrepared('user-1', 'garment-7', { full: new Uint8Array([1]), thumb: new Uint8Array([2]) })).rejects.toThrow('disk full');

  expect(listQueue('user-1')).toEqual([]);
  expect([...mockFiles.keys()].filter((uri) => uri.includes('/uploads/'))).toEqual([]);
});

test('enqueueReplacement sets replace to true', async () => {
  const { enqueueReplacement, listQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/replace.jpg');

  const item = enqueueReplacement('user-1', 'garment-42', 'file:///cache/replace.jpg');

  expect(item.replace).toBe(true);
  expect(item.garmentId).toBe('garment-42');
  const [listed] = listQueue('user-1');
  expect(listed?.replace).toBe(true);
});

test('a new photo and a replacement cut out by default; an edited replacement can skip it', async () => {
  const { enqueuePhotos, enqueueReplacement, listQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/shot.jpg');
  registerSourceFile('file:///cache/replace.jpg');
  registerSourceFile('file:///cache/edited.png');

  const [shot] = enqueuePhotos('user-1', ['file:///cache/shot.jpg']).items as [QueueItem];
  enqueueReplacement('user-1', 'g-replaced', 'file:///cache/replace.jpg');
  jest.advanceTimersByTime(1);
  enqueueReplacement('user-1', 'g-edited', 'file:///cache/edited.png', { cutOut: false });

  expect(shot.cutOut).toBe(true);
  expect(listQueue('user-1').map((item) => [item.garmentId, item.cutOut])).toEqual([
    [shot.garmentId, true],
    ['g-replaced', true],
    ['g-edited', false],
  ]);
});

test('a photo can keep its background: each photo of a batch carries its own cut-out choice', async () => {
  const { enqueuePhotos, listQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/piece-1.jpg');
  registerSourceFile('file:///cache/piece-2.jpg');
  registerSourceFile('file:///cache/piece-3.jpg');

  const { items } = enqueuePhotos('user-1', [
    'file:///cache/piece-1.jpg',
    { uri: 'file:///cache/piece-2.jpg', cutOut: false },
    { uri: 'file:///cache/piece-3.jpg', cutOut: true },
  ]);

  expect(items.map((item) => item.cutOut)).toEqual([true, false, true]);
  expect(listQueue('user-1').map((item) => [item.garmentId, item.cutOut, item.createdAt - (items[0]?.createdAt ?? 0)])).toEqual(
    items.map((item, index) => [item.garmentId, item.cutOut, index]),
  );
  expect(items.every((item) => item.sourceUri.includes('/uploads/'))).toBe(true);
});

test('enqueueReplacement deletes the old row files when nothing was running (captured)', async () => {
  const { enqueuePhotos, enqueueReplacement } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');
  const [first] = enqueuePhotos('user-1', ['file:///cache/a.jpg']).items as [QueueItem];

  registerSourceFile('file:///cache/a2.jpg');
  enqueueReplacement('user-1', first.garmentId, 'file:///cache/a2.jpg');

  expect(mockFiles.has(first.sourceUri)).toBe(false);
});

test('enqueueReplacement deletes the old row files when it had already failed', async () => {
  const { enqueuePhotos, enqueueReplacement, saveItem } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');
  const [first] = enqueuePhotos('user-1', ['file:///cache/a.jpg']).items as [QueueItem];
  saveItem({ ...first, stage: 'uploaded', failed: true, attempts: 8 });

  registerSourceFile('file:///cache/a2.jpg');
  enqueueReplacement('user-1', first.garmentId, 'file:///cache/a2.jpg');

  expect(mockFiles.has(first.sourceUri)).toBe(false);
});

test('enqueueReplacement leaves the old row files for a run that is still in progress', async () => {
  // An item whose worker may still be mid-run (not failed, past 'captured') keeps its files —
  // the worker's own saveItem/removeItem (keyed by source_uri) clean them up once it finishes.
  const { enqueuePhotos, enqueueReplacement, saveItem } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');
  const [first] = enqueuePhotos('user-1', ['file:///cache/a.jpg']).items as [QueueItem];
  const uploaded: QueueItem = {
    ...first,
    stage: 'uploaded',
    fullUri: 'file:///document/uploads/full.webp',
    thumbUri: 'file:///document/uploads/thumb.webp',
  };
  registerSourceFile(uploaded.fullUri as string);
  registerSourceFile(uploaded.thumbUri as string);
  saveItem(uploaded);

  registerSourceFile('file:///cache/a2.jpg');
  enqueueReplacement('user-1', first.garmentId, 'file:///cache/a2.jpg');

  expect(mockFiles.has(uploaded.sourceUri)).toBe(true);
  expect(mockFiles.has(uploaded.fullUri as string)).toBe(true);
  expect(mockFiles.has(uploaded.thumbUri as string)).toBe(true);
});

test('saveItem no-ops when the row has moved on to a different source_uri', async () => {
  // A worker holding a stale snapshot (pre-replacement) must not clobber the replacement row.
  const { enqueuePhotos, enqueueReplacement, saveItem, listQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');
  const [stale] = enqueuePhotos('user-1', ['file:///cache/a.jpg']).items as [QueueItem];

  registerSourceFile('file:///cache/a2.jpg');
  const replacement = enqueueReplacement('user-1', stale.garmentId, 'file:///cache/a2.jpg');

  saveItem({ ...stale, stage: 'prepared', fullUri: 'file:///document/uploads/full.webp', thumbUri: 'file:///document/uploads/thumb.webp' });

  const [listed] = listQueue('user-1');
  expect(listed?.sourceUri).toBe(replacement.sourceUri);
  expect(listed?.stage).toBe('captured');
});

test('removeItem leaves the replacement row and its files alone when the row has moved on to a different source_uri', async () => {
  // A worker finishing a run it started before a replacement landed must not delete the
  // replacement's row or files — only its own (already-renamed-away) source_uri still matches.
  const { enqueuePhotos, enqueueReplacement, removeItem, listQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');
  const [stale] = enqueuePhotos('user-1', ['file:///cache/a.jpg']).items as [QueueItem];

  registerSourceFile('file:///cache/a2.jpg');
  const replacement = enqueueReplacement('user-1', stale.garmentId, 'file:///cache/a2.jpg');

  removeItem(stale);

  const [listed] = listQueue('user-1');
  expect(listed?.garmentId).toBe(replacement.garmentId);
  expect(listed?.sourceUri).toBe(replacement.sourceUri);
  expect(mockFiles.has(replacement.sourceUri)).toBe(true);
});

test('a stale worker finishing after a replacement removes its own snapshot files', async () => {
  // enqueueReplacement keeps a mid-run item's files for the worker to clean up; the worker's
  // removeItem then matches no row, and must still delete the files named in its own snapshot.
  const { enqueuePhotos, enqueueReplacement, listQueue, removeItem, saveItem } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');
  const [first] = enqueuePhotos('user-1', ['file:///cache/a.jpg']).items as [QueueItem];
  const uploaded: QueueItem = {
    ...first,
    stage: 'uploaded',
    fullUri: 'file:///document/uploads/full.webp',
    thumbUri: 'file:///document/uploads/thumb.webp',
  };
  registerSourceFile(uploaded.fullUri as string);
  registerSourceFile(uploaded.thumbUri as string);
  saveItem(uploaded);

  registerSourceFile('file:///cache/a2.jpg');
  const replacement = enqueueReplacement('user-1', first.garmentId, 'file:///cache/a2.jpg');

  removeItem(uploaded);

  expect(mockFiles.has(uploaded.sourceUri)).toBe(false);
  expect(mockFiles.has(uploaded.fullUri as string)).toBe(false);
  expect(mockFiles.has(uploaded.thumbUri as string)).toBe(false);
  expect(listQueue('user-1').map((item) => item.sourceUri)).toEqual([replacement.sourceUri]);
  expect(mockFiles.has(replacement.sourceUri)).toBe(true);
});

test('removeItem deletes the row and its files', async () => {
  const { enqueuePhotos, listQueue, removeItem, saveItem } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');

  const [queued] = enqueuePhotos('user-1', ['file:///cache/a.jpg']).items as [QueueItem];
  const withFiles: QueueItem = {
    ...queued,
    fullUri: 'file:///document/uploads/full.webp',
    thumbUri: 'file:///document/uploads/thumb.webp',
  };
  registerSourceFile(withFiles.fullUri as string);
  registerSourceFile(withFiles.thumbUri as string);
  saveItem(withFiles);

  removeItem(withFiles);

  expect(listQueue('user-1')).toHaveLength(0);
  expect(mockFiles.has(queued.sourceUri)).toBe(false);
  expect(mockFiles.has(withFiles.fullUri as string)).toBe(false);
  expect(mockFiles.has(withFiles.thumbUri as string)).toBe(false);
});

test('removeItem ignores files that are already gone', async () => {
  const { enqueuePhotos, removeItem, listQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');

  const [queued] = enqueuePhotos('user-1', ['file:///cache/a.jpg']).items as [QueueItem];
  mockFiles.delete(queued.sourceUri);

  expect(() => {
    removeItem(queued);
  }).not.toThrow();
  expect(listQueue('user-1')).toHaveLength(0);
});

test('clearQueue removes every row and copied file of one user, and only that user', async () => {
  const { enqueuePhotos, listQueue, clearQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');
  registerSourceFile('file:///cache/b.jpg');
  registerSourceFile('file:///cache/c.jpg');

  const mine = enqueuePhotos('user-1', ['file:///cache/a.jpg', 'file:///cache/b.jpg']).items;
  const [theirs] = enqueuePhotos('user-2', ['file:///cache/c.jpg']).items as [QueueItem];

  clearQueue('user-1');

  expect(listQueue('user-1')).toHaveLength(0);
  for (const item of mine) {
    expect(mockFiles.has(item.sourceUri)).toBe(false);
  }
  expect(listQueue('user-2')).toEqual([theirs]);
  expect(mockFiles.has(theirs.sourceUri)).toBe(true);
});

test('resetFailed clears failure, attempts and backoff', async () => {
  const { enqueuePhotos, saveItem, resetFailed, listQueue } = await loadQueueStore();
  registerSourceFile('file:///cache/a.jpg');

  const [queued] = enqueuePhotos('user-1', ['file:///cache/a.jpg']).items as [QueueItem];
  saveItem({ ...queued, failed: true, attempts: 5, nextAttemptAt: 123456 });

  resetFailed('user-1');

  const [listed] = listQueue('user-1');
  expect(listed?.failed).toBe(false);
  expect(listed?.attempts).toBe(0);
  expect(listed?.nextAttemptAt).toBe(0);
});

test('a replacement enqueued mid-run does not interrupt the running upload or lose the new photo', async () => {
  // The replacement race end to end, against the real queueStore (not the simplified FakeStore
  // runQueue.test.ts uses): gate `prepare` for garment g, call enqueueReplacement(g) while that first run is still
  // mid-`prepare`, then release. The old run must still commit (using the data it already read),
  // removing only its own row/files; the replacement row must survive untouched and be picked up
  // by a follow-up pass.
  const queueStore = await loadQueueStore();
  const { runQueue } = await import('../runQueue');
  registerSourceFile('file:///cache/g.jpg');

  const [original] = queueStore.enqueuePhotos('user-1', ['file:///cache/g.jpg']).items as [QueueItem];

  let releasePrepare!: () => void;
  const gate = new Promise<void>((resolve) => {
    releasePrepare = resolve;
  });
  const steps = {
    prepare: jest.fn(async (sourceUri: string) => {
      await gate;
      return { fullUri: `${sourceUri}.full.webp`, thumbUri: `${sourceUri}.thumb.webp` };
    }),
    upload: jest.fn(() => Promise.resolve()),
    commit: jest.fn(() => Promise.resolve()),
  };

  const firstRun = runQueue('user-1', steps, queueStore, () => 0);
  await Promise.resolve();
  await Promise.resolve();

  registerSourceFile('file:///cache/g-replacement.jpg');
  const replacement = queueStore.enqueueReplacement('user-1', original.garmentId, 'file:///cache/g-replacement.jpg');

  releasePrepare();
  const firstResult = await firstRun;

  expect(firstResult.committed).toBe(1);
  expect(steps.commit).toHaveBeenCalledTimes(1);

  // The replacement survived the first run's saveItem/removeItem calls untouched.
  const [afterFirstRun] = queueStore.listQueue('user-1');
  expect(afterFirstRun?.garmentId).toBe(replacement.garmentId);
  expect(afterFirstRun?.sourceUri).toBe(replacement.sourceUri);
  expect(afterFirstRun?.stage).toBe('captured');
  expect(mockFiles.has(replacement.sourceUri)).toBe(true);

  // A follow-up pass picks up and commits the replacement normally.
  const secondResult = await runQueue('user-1', steps, queueStore, () => 0);
  expect(secondResult.committed).toBe(1);
  expect(queueStore.listQueue('user-1')).toHaveLength(0);
});
