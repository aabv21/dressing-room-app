// The wishlist's rows and photos (docs/database.md#publicwishlist_items), read and written under RLS.
import type { SupabaseClient } from '@supabase/supabase-js';
import { File } from 'expo-file-system';

import type { SavedAttributes } from '../../supabase/functions/_shared/savedAttributes.ts';
import type { PhotoVariant } from '../closet/garmentRepository';
import type { Database, Tables } from '../lib/database.types';
import { runRequest, toRequestError, type RequestError, type RequestOutcome, type RequestResult } from '../lib/requestResult';
import { supabase } from '../lib/supabase';

type Client = SupabaseClient<Database>;

export type WishlistItem = Tables<'wishlist_items'>;

/** `wishlist_items_limit()`'s ceiling. */
export const WISHLIST_LIMIT = 200;
/** `wishlist_items_note_check`. */
export const NOTE_MAX = 200;

const BUCKET = 'garments';

/** What the user may add when saving a check. */
export type WishlistExtras = { price: number | null; currency: string | null; brand: string | null; note: string | null };

export type WishlistInput = WishlistExtras & {
  attributes: SavedAttributes;
  verdict: WishlistItem['verdict'];
  duplicateIds: string[];
  newOutfits: number;
};

export type SaveError = RequestError | 'full';
/** `settled`: false while photos may be stored with no row (docs/app.md#wishlist-srcwishlist). */
export type SaveResult = { ok: true } | { ok: false; error: SaveError; settled: boolean };

export function wishlistPhotoPath(userId: string, itemId: string, variant: PhotoVariant): string {
  return `${userId}/wishlist/${itemId}/${variant}.webp`;
}

/** Newest first; throws on failure. */
export async function listWishlist(client: Client = supabase): Promise<WishlistItem[]> {
  const { data, error } = await client.from('wishlist_items').select('*').order('created_at', { ascending: false }).limit(WISHLIST_LIMIT);
  if (error !== null) throw error;
  return data;
}

/** A Storage failure as a PostgREST-shaped outcome: no HTTP status means the request never got an answer. */
function storageFailure(error: { status?: number | undefined }): RequestOutcome {
  return { error: {}, status: error.status ?? 0 };
}

async function removePhotos(userId: string, id: string, client: Client): Promise<RequestOutcome | null> {
  const removed = await client.storage.from(BUCKET).remove([wishlistPhotoPath(userId, id, 'full'), wishlistPhotoPath(userId, id, 'thumb')]);
  return removed.error === null ? null : storageFailure(removed.error);
}

type Stored = WishlistExtras | 'none' | 'unknown';

async function storedExtras(id: string, client: Client): Promise<Stored> {
  const { data, error } = await client.from('wishlist_items').select('price, currency, brand, note').eq('id', id);
  return error === null ? (data[0] ?? 'none') : 'unknown';
}

const sameExtras = (a: WishlistExtras, b: WishlistExtras): boolean =>
  a.price === b.price && a.currency === b.currency && a.brand === b.brand && a.note === b.note;

/** Whether the item is still there; null when that can't be read. */
export async function isSaved(id: string, client: Client = supabase): Promise<boolean | null> {
  const stored = await storedExtras(id, client).catch((): Stored => 'unknown');
  return stored === 'unknown' ? null : stored !== 'none';
}

/** Takes away the photos of a save that left no row; false when that can't be told or done now. */
export async function settleWishlistPhotos(userId: string, id: string, client: Client = supabase): Promise<boolean> {
  const stored = await storedExtras(id, client);
  if (stored === 'unknown') return false;
  return stored !== 'none' || (await removePhotos(userId, id, client)) === null;
}

/** How many other items the user has, or why that can't be read. */
async function countOthers(id: string, client: Client): Promise<{ count: number } | { failure: RequestError }> {
  const { count, error, status } = await client.from('wishlist_items').select('id', { count: 'exact', head: true }).neq('id', id);
  return error === null ? { count: count ?? 0 } : { failure: toRequestError(error, status) };
}

/** Split from `saveWishlistItem` so the integration tests drive the same writes without expo-file-system. */
export async function saveWishlistItemBytes(
  userId: string,
  id: string,
  input: WishlistInput,
  photos: Readonly<Record<PhotoVariant, Uint8Array<ArrayBuffer>>>,
  client: Client = supabase,
): Promise<SaveResult> {
  // Before any upload, so a full list costs nothing; the database still holds the limit against a race.
  const before = await countOthers(id, client);
  if ('failure' in before) return { ok: false, error: before.failure, settled: false };
  if (before.count >= WISHLIST_LIMIT) return { ok: false, error: 'full', settled: false };

  const { attributes, verdict, duplicateIds, newOutfits, price, currency, brand, note } = input;
  const extras: WishlistExtras = { price, currency, brand, note };
  const row = { inserted: false };
  const result = await runRequest(async () => {
    for (const [variant, bytes] of [
      ['full', photos.full],
      ['thumb', photos.thumb],
    ] as const) {
      // An exact ArrayBuffer, not a view into a pooled buffer: React Native's fetch sends it as-is.
      const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const uploaded = await client.storage.from(BUCKET).upload(wishlistPhotoPath(userId, id, variant), body, { contentType: 'image/webp', upsert: true });
      if (uploaded.error !== null) return storageFailure(uploaded.error);
    }
    const response = await client
      .from('wishlist_items')
      .upsert(
        { id, user_id: userId, ...attributes, ...extras, verdict, duplicate_ids: duplicateIds, new_outfits: newOutfits },
        { onConflict: 'id', ignoreDuplicates: true },
      )
      .select('id');
    row.inserted = (response.data?.length ?? 0) > 0;
    return response;
  });
  if (result.ok && row.inserted) return { ok: true };

  // Either the save failed, or an earlier attempt's row was already there and was left as it was.
  const stored = await storedExtras(id, client).catch((): Stored => 'unknown');
  const error = result.ok ? 'unknown' : result.error;
  if (stored === 'unknown') return { ok: false, error, settled: false };
  if (stored === 'none') {
    const settled = await removePhotos(userId, id, client).then((failure) => failure === null, () => false);
    // The limit and the value checks share one code (23514), so a refusal is told apart by counting again.
    const after = error === 'invalid' ? await countOthers(id, client) : null;
    const full = after !== null && 'count' in after && after.count >= WISHLIST_LIMIT;
    return { ok: false, error: full ? 'full' : error, settled };
  }
  if (sameExtras(stored, extras)) return { ok: true };
  const updated = await runRequest(
    () => client.from('wishlist_items').update(extras).eq('id', id).select('id'),
    ({ data }) => Array.isArray(data) && data.length > 0,
  );
  return updated.ok ? { ok: true } : { ok: false, error: updated.error, settled: true };
}

/** `id` stays the same across retries of one save, so a lost answer never saves the piece twice. */
export async function saveWishlistItem(
  userId: string,
  id: string,
  input: WishlistInput,
  files: { fullUri: string; thumbUri: string },
  client: Client = supabase,
): Promise<SaveResult> {
  let photos: Record<PhotoVariant, Uint8Array<ArrayBuffer>>;
  try {
    photos = { full: await new File(files.fullUri).bytes(), thumb: await new File(files.thumbUri).bytes() };
  } catch {
    return { ok: false, error: 'unknown', settled: false };
  }
  return saveWishlistItemBytes(userId, id, input, photos, client);
}

/** Photos first, so a failure part-way leaves the row for a retry instead of orphaned photos. */
export function removeWishlistItem(userId: string, id: string, client: Client = supabase): Promise<RequestResult> {
  return runRequest(async () => (await removePhotos(userId, id, client)) ?? client.from('wishlist_items').delete().eq('id', id));
}
