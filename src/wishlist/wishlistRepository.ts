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
export type SaveResult = { ok: true } | { ok: false; error: SaveError };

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

/**
 * After a failed save: true when the row is there after all (only its answer was lost). Without a row its
 * photos go; when that can't be read they stay, and a retry under the same id overwrites them.
 */
async function savedAfterAll(userId: string, id: string, client: Client): Promise<boolean> {
  const { data, error } = await client.from('wishlist_items').select('id').eq('id', id);
  if (error !== null) return false;
  if (data.length > 0) return true;
  await removePhotos(userId, id, client);
  return false;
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
  const others = await client.from('wishlist_items').select('id', { count: 'exact', head: true }).neq('id', id);
  if (others.error !== null) return { ok: false, error: toRequestError(others.error, others.status) };
  if ((others.count ?? 0) >= WISHLIST_LIMIT) return { ok: false, error: 'full' };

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
    const { attributes, duplicateIds, newOutfits, ...rest } = input;
    return client
      .from('wishlist_items')
      .upsert({ id, user_id: userId, ...attributes, ...rest, duplicate_ids: duplicateIds, new_outfits: newOutfits }, { onConflict: 'id', ignoreDuplicates: true });
  });
  if (result.ok) return result;
  return (await savedAfterAll(userId, id, client).catch(() => false)) ? { ok: true } : result;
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
    return { ok: false, error: 'unknown' };
  }
  return saveWishlistItemBytes(userId, id, input, photos, client);
}

/** Photos first, so a failure part-way leaves the row for a retry instead of orphaned photos. */
export function removeWishlistItem(userId: string, id: string, client: Client = supabase): Promise<RequestResult> {
  return runRequest(async () => (await removePhotos(userId, id, client)) ?? client.from('wishlist_items').delete().eq('id', id));
}
