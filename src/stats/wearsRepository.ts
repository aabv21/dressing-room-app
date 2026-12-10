import type { SupabaseClient } from '@supabase/supabase-js';
import { File } from 'expo-file-system';

import type { Occasion } from '../closet/catalog';
import type { PhotoVariant } from '../closet/garmentRepository';
import type { Database } from '../lib/database.types';
import { runRequest, type RequestError, type RequestOutcome, type RequestResult } from '../lib/requestResult';
import { supabase } from '../lib/supabase';

type Client = SupabaseClient<Database>;

export type WearWithItems = {
  id: string;
  wornOn: string;
  occasion: Occasion | null;
  score: number | null;
  /** When its outfit photo was attached (the photo's cache key); absent on a queued wear or an older stored one. */
  photoAt?: string | null;
  garmentIds: string[];
};

type WearRow = {
  id: string;
  worn_on: string;
  occasion: Occasion | null;
  score: number | null;
  photo_updated_at: string | null;
  outfits: { outfit_items: { garment_id: string }[] } | null;
};

const BUCKET = 'garments';

/** Rows per request: PostgREST's `max_rows`, Supabase's default 1000. */
export const WEARS_PAGE_SIZE = 1000;
// NOTE: past 20,000 wears a range loses its oldest, and a hosted `max_rows` below the page size stops
// after one page; upgrade path: page by `worn_on` instead of offset, until a page comes back empty.
/** At most this many pages per call (20,000 wears, far above a year of daily outfits). */
export const WEARS_MAX_PAGES = 20;

/** Wears with `worn_on` in `[from, to]`, newest first, paged until one comes back short; throws on failure. */
export async function listWears(from: string, to: string, client: Client = supabase): Promise<WearWithItems[]> {
  // By id: a wear logged or deleted between two page reads shifts the pages, and a row can come back
  // twice; a repeat is kept once (a row skipped that way is the offset paging's known limit).
  const rows = new Map<string, WearRow>();
  for (let page = 0; page < WEARS_MAX_PAGES; page += 1) {
    const start = page * WEARS_PAGE_SIZE;
    const { data, error } = await client
      .from('wears')
      .select('id, worn_on, occasion, score, photo_updated_at, outfit_id, outfits(outfit_items(garment_id))')
      .gte('worn_on', from)
      .lte('worn_on', to)
      .order('worn_on', { ascending: false })
      // Within a day the latest logged wear comes first (the diary's thumbnail is the latest one's).
      .order('created_at', { ascending: false })
      // A total order, so consecutive pages never repeat or skip a row.
      .order('id', { ascending: false })
      .range(start, start + WEARS_PAGE_SIZE - 1);
    if (error !== null) {
      throw error;
    }
    const pageRows = data as WearRow[];
    for (const row of pageRows) rows.set(row.id, row);
    if (pageRows.length < WEARS_PAGE_SIZE) {
      break;
    }
  }
  return [...rows.values()].map((row) => ({
    id: row.id,
    wornOn: row.worn_on,
    occasion: row.occasion,
    score: row.score,
    photoAt: row.photo_updated_at,
    garmentIds: (row.outfits?.outfit_items ?? []).map((item) => item.garment_id),
  }));
}

const reachedRow = ({ data }: { data?: unknown }): boolean => Array.isArray(data) && data.length > 0;

/** `{uid}/wears/{wearId}/{variant}.webp`: under the user's folder, which the bucket's policies scope. */
export function wearPhotoPath(userId: string, wearId: string, variant: PhotoVariant): string {
  return `${userId}/wears/${wearId}/${variant}.webp`;
}

/** A Storage failure as a PostgREST-shaped outcome: no HTTP status means the request never got an answer. */
function storageFailure(error: { status?: number | undefined }): RequestOutcome {
  return { error: {}, status: error.status ?? 0 };
}

async function removePhotos(userId: string, wearId: string, client: Client): Promise<RequestOutcome | null> {
  const removed = await client.storage
    .from(BUCKET)
    .remove([wearPhotoPath(userId, wearId, 'full'), wearPhotoPath(userId, wearId, 'thumb')]);
  return removed.error === null ? null : storageFailure(removed.error);
}

/**
 * Its photo first, so a failure part-way leaves the row for a retry instead of an orphaned photo; a
 * missing photo counts as removed. A trigger lowers the garments' wear counts.
 */
export function deleteWear(userId: string, id: string, client: Client = supabase): Promise<RequestResult> {
  return runRequest(async () => (await removePhotos(userId, id, client)) ?? client.from('wears').delete().eq('id', id).select('id'), reachedRow);
}

export type AttachResult = { ok: true; photoAt: string } | { ok: false; error: RequestError };

/**
 * After a failed attach: both files go unless the entry points at a photo (a replace, or a stamp whose
 * answer was lost), so none outlives an entry deleted on another phone. When the entry can't be read, they stay.
 * NOTE: offline right after uploading to an entry deleted elsewhere, its files wait for the account's deletion; upgrade: a server sweep of wears/ folders with no row, if one is ever found.
 */
async function removeUnattached(userId: string, wearId: string, client: Client): Promise<void> {
  const { data, error } = await client.from('wears').select('photo_updated_at').eq('id', wearId);
  if (error === null && (data[0]?.photo_updated_at ?? null) === null) await removePhotos(userId, wearId, client);
}

/** Split from `attachWearPhoto` so the integration tests drive the same writes without expo-file-system. */
export async function attachWearPhotoBytes(
  userId: string,
  wearId: string,
  photos: Readonly<Record<PhotoVariant, Uint8Array<ArrayBuffer>>>,
  client: Client = supabase,
): Promise<AttachResult> {
  const stored: { at: string | null } = { at: null };
  const result = await runRequest(
    async () => {
      for (const [variant, bytes] of [
        ['full', photos.full],
        ['thumb', photos.thumb],
      ] as const) {
        // An exact ArrayBuffer, not a view into a pooled buffer: React Native's fetch sends it as-is.
        const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        const uploaded = await client.storage
          .from(BUCKET)
          .upload(wearPhotoPath(userId, wearId, variant), body, { contentType: 'image/webp', upsert: true });
        if (uploaded.error !== null) return storageFailure(uploaded.error);
      }
      // `'now'` is the server's clock: the cache key never runs backwards on a phone set to the wrong time.
      const response = await client.from('wears').update({ photo_updated_at: 'now' }).eq('id', wearId).select('photo_updated_at');
      stored.at = response.data?.[0]?.photo_updated_at ?? null;
      return response;
    },
    () => stored.at !== null,
  );
  if (!result.ok) {
    // Best effort: the failure to report is the attach's own.
    await removeUnattached(userId, wearId, client).catch(() => undefined);
    return result;
  }
  return stored.at === null ? { ok: false, error: 'unknown' } : { ok: true, photoAt: stored.at };
}

/** Uploads the prepared WebPs (`prepareOutfitPhoto`) as the wear's photo, replacing any, then stamps the wear. */
export async function attachWearPhoto(
  userId: string,
  wearId: string,
  files: { fullUri: string; thumbUri: string },
  client: Client = supabase,
): Promise<AttachResult> {
  let photos: Record<PhotoVariant, Uint8Array<ArrayBuffer>>;
  try {
    photos = { full: await new File(files.fullUri).bytes(), thumb: await new File(files.thumbUri).bytes() };
  } catch {
    return { ok: false, error: 'unknown' };
  }
  return attachWearPhotoBytes(userId, wearId, photos, client);
}

/** The photo pair first, then the column: offline, the wear still points at the photo that's still stored. */
export function removeWearPhoto(userId: string, wearId: string, client: Client = supabase): Promise<RequestResult> {
  return runRequest(
    async () =>
      (await removePhotos(userId, wearId, client)) ??
      client.from('wears').update({ photo_updated_at: null }).eq('id', wearId).select('id'),
    reachedRow,
  );
}
