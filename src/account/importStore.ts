// What the closet import writes, through the signed-in user's own client: plain inserts under RLS and
// the column grants, and Storage uploads under the user's folder (docs/database.md#importing-a-closet).

import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database, Json, TablesInsert } from '../lib/database.types';
import { INVALID_VALUE_CODES } from '../lib/requestResult';

type Client = SupabaseClient<Database>;

type Exact<T, K extends keyof T> = Required<Pick<T, K>>;

/** Every column each insert states, so a batch never mixes defaults and values. */
export type Rows = {
  garment: Exact<
    TablesInsert<'garments'>,
    | 'id'
    | 'user_id'
    | 'source_id'
    | 'category'
    | 'colors'
    | 'pattern'
    | 'material'
    | 'formality'
    | 'seasons'
    | 'warmth'
    | 'fit'
    | 'occasions'
    | 'status'
    | 'sold'
    | 'suggest'
    | 'reviewed_at'
    | 'created_at'
    | 'price'
    | 'currency'
    | 'brand'
    | 'size'
    | 'notes'
  >;
  outfit: Exact<TablesInsert<'outfits'>, 'id' | 'user_id' | 'source_id' | 'saved_at' | 'created_at' | 'score' | 'name' | 'occasion'>;
  outfitItem: Exact<TablesInsert<'outfit_items'>, 'outfit_id' | 'garment_id'>;
  wear: Exact<TablesInsert<'wears'>, 'id' | 'user_id' | 'outfit_id' | 'worn_on' | 'occasion' | 'score' | 'created_at' | 'photo_updated_at'>;
  plan: Exact<TablesInsert<'planned_outfits'>, 'id' | 'user_id' | 'planned_on' | 'garment_ids' | 'occasion'>;
  trip: Exact<TablesInsert<'saved_trips'>, 'id' | 'user_id' | 'city' | 'start_on' | 'end_on' | 'occasion'> & { result: NonNullable<Json> };
  wishlistItem: Exact<
    TablesInsert<'wishlist_items'>,
    | 'id'
    | 'user_id'
    | 'category'
    | 'colors'
    | 'pattern'
    | 'material'
    | 'formality'
    | 'seasons'
    | 'warmth'
    | 'fit'
    | 'occasions'
    | 'price'
    | 'currency'
    | 'brand'
    | 'note'
    | 'verdict'
    | 'duplicate_ids'
    | 'new_outfits'
  >;
  dismissed: Exact<TablesInsert<'dismissed_outfits'>, 'user_id' | 'outfit_key'>;
};

export type PhotoFolder = 'wears' | 'wishlist';

/**
 * `network`: no answer (the run stops and can resume); `conflict`: a unique key other than the id
 * (`23505`); `refused`: the row's values or a limit (`23514` and kin); `unknown`: anything else.
 */
export type StoreErrorKind = 'network' | 'conflict' | 'refused' | 'unknown';

export class ImportStoreError extends Error {
  readonly kind: StoreErrorKind;
  constructor(kind: StoreErrorKind) {
    super(`import store: ${kind}`);
    this.name = 'ImportStoreError';
    this.kind = kind;
  }
}

/** Each write is idempotent on its row's id (or its key), so a resumed run never writes a row twice. */
export type ImportStore = {
  /** This account's garments whose id or source id is one of `ids`. */
  findGarments(ids: readonly string[]): Promise<{ id: string; source_id: string | null }[]>;
  findOutfits(ids: readonly string[]): Promise<{ id: string; source_id: string | null }[]>;
  /** This account's wears of these outfits, by day. */
  findWears(outfitIds: readonly string[]): Promise<{ outfit_id: string; worn_on: string }[]>;
  tripKeys(): Promise<{ city: string; start_on: string; end_on: string }[]>;
  wishlistItems(): Promise<Pick<Rows['wishlistItem'], 'category' | 'colors' | 'pattern' | 'material' | 'brand' | 'note' | 'price' | 'currency'>[]>;
  insertGarments(rows: readonly Rows['garment'][]): Promise<void>;
  insertOutfits(rows: readonly Rows['outfit'][]): Promise<void>;
  insertOutfitItems(rows: readonly Rows['outfitItem'][]): Promise<void>;
  insertWears(rows: readonly Rows['wear'][]): Promise<void>;
  /** A day the account already planned is a `conflict`. */
  insertPlan(row: Rows['plan']): Promise<void>;
  insertTrip(row: Rows['trip']): Promise<void>;
  insertWishlistItem(row: Rows['wishlistItem']): Promise<void>;
  insertDismissed(rows: readonly Rows['dismissed'][]): Promise<void>;
  uploadPhoto(folder: PhotoFolder, rowId: string, kind: 'full' | 'thumb', bytes: Uint8Array<ArrayBuffer>): Promise<void>;
  removePhotos(folder: PhotoFolder, rowId: string): Promise<void>;
};

type Outcome = { error: { code?: string } | null; status: number };

function kindOf(error: { code?: string }, status: number): StoreErrorKind {
  if (status === 0) return 'network';
  if (error.code === '23505') return 'conflict';
  return error.code !== undefined && INVALID_VALUE_CODES.has(error.code) ? 'refused' : 'unknown';
}

async function run<T extends Outcome>(request: () => PromiseLike<T>): Promise<T> {
  let response: T;
  try {
    response = await request();
  } catch (error) {
    throw new ImportStoreError(error instanceof TypeError ? 'network' : 'unknown');
  }
  if (response.error !== null) throw new ImportStoreError(kindOf(response.error, response.status));
  return response;
}

/** Storage puts most client errors in a 400's body (`statusCode`); a 4xx other than a retryable one is the photo's fault. */
function storageKind(error: { status?: number | undefined; statusCode?: string | undefined }): StoreErrorKind {
  const status = error.status === 400 && error.statusCode !== undefined ? Number(error.statusCode) : error.status;
  if (status === undefined) return 'network';
  return status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status) ? 'refused' : 'unknown';
}

// Ids per lookup: two `in` lists of 50 uuids keep the request line under the gateway's 8 KB.
const LOOKUP = 50;

/** The import's writes through `client`, the signed-in user's own (never the service role). */
export function supabaseImportStore(client: Client, userId: string): ImportStore {
  // The same folders the Diary and the wishlist use: docs/database.md#storagebuckets--storageobjects-garments-bucket.
  const photoPath = (folder: PhotoFolder, rowId: string, kind: 'full' | 'thumb'): string => `${userId}/${folder}/${rowId}/${kind}.webp`;
  const find = async (table: 'garments' | 'outfits', ids: readonly string[]): Promise<{ id: string; source_id: string | null }[]> => {
    const found: { id: string; source_id: string | null }[] = [];
    for (let at = 0; at < ids.length; at += LOOKUP) {
      const list = ids.slice(at, at + LOOKUP).join(',');
      // The account's own rows only: a household member's shared garment may carry one of the file's ids.
      const { data } = await run(() => client.from(table).select('id, source_id').eq('user_id', userId).or(`id.in.(${list}),source_id.in.(${list})`));
      found.push(...(data ?? []));
    }
    return found;
  };
  return {
    findGarments: (ids) => find('garments', ids),
    findOutfits: (ids) => find('outfits', ids),
    findWears: async (outfitIds) => {
      const found: { outfit_id: string; worn_on: string }[] = [];
      for (let at = 0; at < outfitIds.length; at += LOOKUP * 2) {
        const { data } = await run(() => client.from('wears').select('outfit_id, worn_on').in('outfit_id', outfitIds.slice(at, at + LOOKUP * 2)));
        found.push(...(data ?? []));
      }
      return found;
    },
    tripKeys: async () => (await run(() => client.from('saved_trips').select('city, start_on, end_on'))).data ?? [],
    wishlistItems: async () =>
      (await run(() => client.from('wishlist_items').select('category, colors, pattern, material, brand, note, price, currency'))).data ?? [],
    insertGarments: async (rows) => {
      await run(() => client.from('garments').upsert([...rows], { onConflict: 'id', ignoreDuplicates: true }));
    },
    insertOutfits: async (rows) => {
      await run(() => client.from('outfits').upsert([...rows], { onConflict: 'id', ignoreDuplicates: true }));
    },
    insertOutfitItems: async (rows) => {
      await run(() => client.from('outfit_items').upsert([...rows], { onConflict: 'outfit_id,garment_id', ignoreDuplicates: true }));
    },
    insertWears: async (rows) => {
      await run(() => client.from('wears').upsert([...rows], { onConflict: 'id', ignoreDuplicates: true }));
    },
    insertPlan: async (row) => {
      await run(() => client.from('planned_outfits').upsert(row, { onConflict: 'id', ignoreDuplicates: true }));
    },
    insertTrip: async (row) => {
      await run(() => client.from('saved_trips').upsert(row, { onConflict: 'id', ignoreDuplicates: true }));
    },
    insertWishlistItem: async (row) => {
      await run(() => client.from('wishlist_items').upsert(row, { onConflict: 'id', ignoreDuplicates: true }));
    },
    insertDismissed: async (rows) => {
      await run(() => client.from('dismissed_outfits').upsert([...rows], { onConflict: 'user_id,outfit_key', ignoreDuplicates: true }));
    },
    uploadPhoto: async (folder, rowId, kind, bytes) => {
      // An exact ArrayBuffer, not a view into a pooled buffer: React Native's fetch sends it as-is.
      const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const { error } = await client.storage.from('garments').upload(photoPath(folder, rowId, kind), body, { contentType: 'image/webp', upsert: true });
      if (error !== null) throw new ImportStoreError(storageKind(error));
    },
    removePhotos: async (folder, rowId) => {
      const { error } = await client.storage.from('garments').remove([photoPath(folder, rowId, 'full'), photoPath(folder, rowId, 'thumb')]);
      if (error !== null) throw new ImportStoreError(storageKind(error));
    },
  };
}
