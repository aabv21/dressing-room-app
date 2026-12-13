import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { openDatabaseSync } from 'expo-sqlite';

import { parseStoredDetails, type GarmentDetails } from '../garmentDetails';

// The persisted upload queue (one row per photo, surviving restarts) and its copies under
// `Paths.document/uploads/`; `runQueue.ts` drives the stages.

export type QueueStage = 'captured' | 'prepared' | 'uploaded';

export type QueueItem = {
  garmentId: string;
  userId: string;
  replace: boolean;
  sourceUri: string;
  stage: QueueStage;
  fullUri: string | null;
  thumbUri: string | null;
  attempts: number;
  nextAttemptAt: number;
  failed: boolean;
  createdAt: number;
  /** What a store link found, inserted with the garment; null for a camera or gallery photo. */
  details: GarmentDetails | null;
  /** Whether prepare removes the background first; false for an edited photo kept as it is. */
  cutOut: boolean;
};

type QueueRow = {
  garment_id: string;
  user_id: string;
  replace: number;
  source_uri: string;
  stage: QueueStage;
  full_uri: string | null;
  thumb_uri: string | null;
  attempts: number;
  next_attempt_at: number;
  failed: number;
  created_at: number;
  /** JSON; absent from a row read through an older table shape. */
  details?: string | null;
  /** 0 or 1; absent from a row read through an older table shape. */
  cut_out?: number | null;
};

// NOTE: the database opens at import (tests mock expo-sqlite first); upgrade: open it lazily if a screen needs this module.
const db = openDatabaseSync('upload-queue.db');

/** The schema version in `PRAGMA user_version`: 2 added `details`, 3 `cut_out`. */
const SCHEMA_VERSION = 3;

const CUT_OUT_COLUMN = 'cut_out INTEGER NOT NULL DEFAULT 1 CHECK (cut_out IN (0, 1))';

const tableExisted =
  db.getFirstSync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'upload_queue'") !==
  null;

db.execSync(`
  CREATE TABLE IF NOT EXISTS upload_queue (
    garment_id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    "replace" INTEGER NOT NULL CHECK ("replace" IN (0, 1)),
    source_uri TEXT NOT NULL,
    stage TEXT NOT NULL CHECK (stage IN ('captured', 'prepared', 'uploaded')),
    full_uri TEXT,
    thumb_uri TEXT,
    attempts INTEGER NOT NULL,
    next_attempt_at INTEGER NOT NULL,
    failed INTEGER NOT NULL CHECK (failed IN (0, 1)),
    created_at INTEGER NOT NULL,
    details TEXT,
    ${CUT_OUT_COLUMN}
  );
`);
// A queue from an older build may still hold photos: it gains each column in place, its rows reading no
// details and cutting out as before.
if (tableExisted) {
  const columns = new Set(db.getAllSync<{ name: string }>('PRAGMA table_info(upload_queue)').map((column) => column.name));
  if (!columns.has('details')) db.execSync('ALTER TABLE upload_queue ADD COLUMN details TEXT');
  if (!columns.has('cut_out')) db.execSync(`ALTER TABLE upload_queue ADD COLUMN ${CUT_OUT_COLUMN}`);
}
// NOTE: a pre-v1 table (none released) gains the columns but no CHECKs and stays at version 0; upgrade: rebuild it with its CHECKs in a migration; trigger: a phone reporting user_version 0.
const version = tableExisted ? db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version : undefined;
if (!tableExisted || version === 1 || version === 2) {
  db.execSync(`PRAGMA user_version = ${String(SCHEMA_VERSION)}`);
}

function rowToItem(row: QueueRow): QueueItem {
  return {
    garmentId: row.garment_id,
    userId: row.user_id,
    replace: row['replace'] === 1,
    sourceUri: row.source_uri,
    stage: row.stage,
    fullUri: row.full_uri,
    thumbUri: row.thumb_uri,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    failed: row.failed === 1,
    createdAt: row.created_at,
    details: parseStoredDetails(row.details ?? null),
    cutOut: row.cut_out !== 0,
  };
}

function upsert(item: QueueItem): void {
  db.runSync(
    `INSERT INTO upload_queue
       (garment_id, user_id, "replace", source_uri, stage, full_uri, thumb_uri, attempts, next_attempt_at, failed, created_at, details, cut_out)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(garment_id) DO UPDATE SET
       user_id = excluded.user_id,
       "replace" = excluded."replace",
       source_uri = excluded.source_uri,
       stage = excluded.stage,
       full_uri = excluded.full_uri,
       thumb_uri = excluded.thumb_uri,
       attempts = excluded.attempts,
       next_attempt_at = excluded.next_attempt_at,
       failed = excluded.failed,
       created_at = excluded.created_at,
       details = excluded.details,
       cut_out = excluded.cut_out;`,
    [
      item.garmentId,
      item.userId,
      item.replace ? 1 : 0,
      item.sourceUri,
      item.stage,
      item.fullUri,
      item.thumbUri,
      item.attempts,
      item.nextAttemptAt,
      item.failed ? 1 : 0,
      item.createdAt,
      item.details === null ? null : JSON.stringify(item.details),
      item.cutOut ? 1 : 0,
    ],
  );
}

function getRow(garmentId: string): QueueRow | null {
  return db.getFirstSync<QueueRow>('SELECT * FROM upload_queue WHERE garment_id = ?;', [garmentId]);
}

// NOTE: a uuid keeps a replacement's copy apart from an in-flight worker's (see `saveItem`); callers read `sourceUri`.
function copyIntoUploads(garmentId: string, sourceUri: string): string {
  const uploadsDir = new Directory(Paths.document, 'uploads');
  // `idempotent` (not `overwrite`) is what lets `create()` succeed on an existing directory.
  uploadsDir.create({ intermediates: true, idempotent: true });
  const ext = Paths.extname(sourceUri).replace(/^\./, '') || 'jpg';
  const destination = new File(uploadsDir, `${garmentId}-${Crypto.randomUUID()}-source.${ext}`);
  const source = new File(sourceUri);
  source.copySync(destination, { overwrite: true });
  return destination.uri;
}

function deleteIfExists(uri: string | null): void {
  if (uri === null) return;
  const file = new File(uri);
  if (!file.exists) return;
  try {
    file.delete();
  } catch {
    // Already gone, or unreadable — nothing left to clean up.
  }
}

/** A photo to queue: its URI (cut out), or with its own choice, such as a piece cropped from a mirror photo. */
export type PhotoToQueue = string | { uri: string; cutOut: boolean };

/**
 * Copies and queues each photo, with `details` for its garment's insert. A photo that can't be copied
 * (a full disk, a source gone meanwhile) is counted in `failed` and the rest are still queued. Each
 * photo is created one millisecond after the previous one, so a burst uploads in the order it was taken.
 */
export function enqueuePhotos(
  userId: string,
  photos: readonly PhotoToQueue[],
  details: GarmentDetails | null = null,
): { items: QueueItem[]; failed: number } {
  const now = Date.now();
  const items: QueueItem[] = [];
  let failed = 0;
  photos.forEach((photo, index) => {
    const { uri: sourceUri, cutOut } = typeof photo === 'string' ? { uri: photo, cutOut: true } : photo;
    const garmentId = Crypto.randomUUID();
    let copiedUri: string;
    try {
      copiedUri = copyIntoUploads(garmentId, sourceUri);
    } catch {
      failed += 1;
      return;
    }
    const item: QueueItem = {
      garmentId,
      userId,
      replace: false,
      sourceUri: copiedUri,
      stage: 'captured',
      fullUri: null,
      thumbUri: null,
      attempts: 0,
      nextAttemptAt: 0,
      failed: false,
      createdAt: now + index,
      details,
      cutOut,
    };
    upsert(item);
    items.push(item);
  });
  return { items, failed };
}

/**
 * An imported garment's photos, already WebP: queued `prepared`, so the queue only uploads them (no
 * cut-out). The garment's row exists, so the commit is a replacement's: it bumps `photo_version`, or
 * removes the photos if the garment was deleted meanwhile. A failed write queues nothing.
 */
export async function enqueuePrepared(userId: string, garmentId: string, photos: { full: Uint8Array; thumb: Uint8Array }): Promise<QueueItem> {
  const uploadsDir = new Directory(Paths.document, 'uploads');
  uploadsDir.create({ intermediates: true, idempotent: true });
  const stem = `${garmentId}-${Crypto.randomUUID()}`;
  const full = new File(uploadsDir, `${stem}-full.webp`);
  const thumb = new File(uploadsDir, `${stem}-thumb.webp`);
  try {
    await full.write(photos.full);
    await thumb.write(photos.thumb);
  } catch (error) {
    deleteIfExists(full.uri);
    deleteIfExists(thumb.uri);
    throw error;
  }
  const item: QueueItem = {
    garmentId,
    userId,
    replace: true,
    sourceUri: full.uri,
    stage: 'prepared',
    fullUri: full.uri,
    thumbUri: thumb.uri,
    attempts: 0,
    nextAttemptAt: 0,
    failed: false,
    createdAt: Date.now(),
    details: null,
    cutOut: true,
  };
  upsert(item);
  return item;
}

/** Queues a new photo for an existing garment; `cutOut: false` keeps an edited photo's own background. */
export function enqueueReplacement(
  userId: string,
  garmentId: string,
  sourceUri: string,
  { cutOut = true }: { cutOut?: boolean } = {},
): QueueItem {
  const previous = getRow(garmentId);
  const copiedUri = copyIntoUploads(garmentId, sourceUri);
  const item: QueueItem = {
    garmentId,
    userId,
    replace: true,
    sourceUri: copiedUri,
    stage: 'captured',
    fullUri: null,
    thumbUri: null,
    attempts: 0,
    nextAttemptAt: 0,
    failed: false,
    createdAt: Date.now(),
    details: null,
    cutOut,
  };
  upsert(item);
  // Only a `captured` or failed row's files are safe to delete: any other may have a worker mid-run,
  // whose own `removeItem` cleans up its snapshot (keyed on `source_uri`, never the replacement's).
  // NOTE: a replaced prepared/uploaded row in backoff leaks its 3 files; upgrade: sweep orphans on provider mount.
  if (previous !== null && (previous.stage === 'captured' || previous.failed === 1)) {
    deleteIfExists(previous.source_uri);
    deleteIfExists(previous.full_uri);
    deleteIfExists(previous.thumb_uri);
  }
  return item;
}

export function listQueue(userId: string): QueueItem[] {
  const rows = db.getAllSync<QueueRow>(
    'SELECT * FROM upload_queue WHERE user_id = ? ORDER BY created_at ASC;',
    [userId],
  );
  return rows.map(rowToItem);
}

// A `runQueue` worker calls these with the snapshot it read; both also match `source_uri`, so after
// `enqueueReplacement` swapped the row a stale write affects zero rows and the replacement survives.

export function saveItem(item: QueueItem): void {
  db.runSync(
    `UPDATE upload_queue SET
       user_id = ?,
       "replace" = ?,
       stage = ?,
       full_uri = ?,
       thumb_uri = ?,
       attempts = ?,
       next_attempt_at = ?,
       failed = ?,
       created_at = ?
     WHERE garment_id = ? AND source_uri = ?;`,
    [
      item.userId,
      item.replace ? 1 : 0,
      item.stage,
      item.fullUri,
      item.thumbUri,
      item.attempts,
      item.nextAttemptAt,
      item.failed ? 1 : 0,
      item.createdAt,
      item.garmentId,
      item.sourceUri,
    ],
  );
}

export function removeItem(item: QueueItem): void {
  db.runSync('DELETE FROM upload_queue WHERE garment_id = ? AND source_uri = ?;', [item.garmentId, item.sourceUri]);
  // The snapshot's files are this caller's even when a replacement took the row: every name is unique.
  deleteIfExists(item.sourceUri);
  deleteIfExists(item.fullUri);
  deleteIfExists(item.thumbUri);
}

/** Removes every queued photo of `userId`, rows and on-device copies (pause the queue first). */
export function clearQueue(userId: string): void {
  for (const item of listQueue(userId)) {
    removeItem(item);
  }
}

export function resetFailed(userId: string): void {
  db.runSync(
    'UPDATE upload_queue SET failed = 0, attempts = 0, next_attempt_at = 0 WHERE user_id = ?;',
    [userId],
  );
}
