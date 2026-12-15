import type { SupabaseClient } from '@supabase/supabase-js';
import { File } from 'expo-file-system';

import type { Database, Tables, TablesUpdate } from '../lib/database.types';
import { runRequest, type RequestError, type RequestOutcome, type RequestResult } from '../lib/requestResult';
import { supabase } from '../lib/supabase';
import { insertableDetails, type GarmentDetails } from './garmentDetails';
import { PermanentUploadError } from './upload/permanentUploadError';

export type Garment = Tables<'garments'>;

/** The attribute, status, pin, suggest, price, own-text and sharing columns the closet UI edits (the column grants allow a few more). */
export type GarmentPatch = Pick<
  TablesUpdate<'garments'>,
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
  | 'pinned_on'
  | 'suggest'
  | 'price'
  | 'currency'
  | 'brand'
  | 'size'
  | 'notes'
  | 'visibility'
>;

export type PhotoVariant = 'full' | 'thumb';

type Client = SupabaseClient<Database>;

const BUCKET = 'garments';
const SIGNED_URL_EXPIRY_S = 3600;
/** A household member's photos: a link outlives leaving the household by 10 minutes at most. */
export const FAMILY_PHOTO_EXPIRY_S = 600;

export function garmentPhotoPath(userId: string, garmentId: string, variant: PhotoVariant): string {
  return `${userId}/${garmentId}/${variant}.webp`;
}

/**
 * The user's own garments, newest first. Named in the query, since RLS also shows a household member's shared
 * ones (docs/app.md#household-srchousehold).
 */
export async function listGarments(userId: string, client: Client = supabase): Promise<Garment[]> {
  const { data, error } = await client.from('garments').select('*').eq('user_id', userId).order('created_at', { ascending: false });
  if (error !== null) {
    throw error;
  }
  return data;
}

/** Signed URLs (valid an hour unless `expiresIn` says otherwise) keyed by path; a path that can't be signed is simply absent. */
export async function signedPhotoUrls(
  paths: readonly string[],
  client: Client = supabase,
  expiresIn: number = SIGNED_URL_EXPIRY_S,
): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (paths.length === 0) {
    return urls;
  }
  const { data, error } = await client.storage.from(BUCKET).createSignedUrls([...paths], expiresIn);
  if (error !== null) {
    throw error;
  }
  for (const entry of data) {
    if (entry.error === null && entry.path !== null && entry.signedUrl !== null) {
      urls.set(entry.path, entry.signedUrl);
    }
  }
  return urls;
}

/**
 * Storage answers most client errors with HTTP 400 and the real status in the body (`statusCode`, e.g.
 * 413 over the bucket limit). The body is trusted only on a 400, so a server error can't pose as a 4xx.
 */
function storageStatus(error: { status: number | undefined; statusCode: string | undefined }): number | undefined {
  const fromBody = Number(error.statusCode);
  const bodyStatus = Number.isInteger(fromBody) && fromBody >= 100 && fromBody < 600 ? fromBody : undefined;
  return error.status === 400 && bodyStatus !== undefined ? bodyStatus : (error.status ?? bodyStatus);
}

/**
 * A 4xx never succeeds as sent, except 408, 429, and 401/403: an expired session or RLS under another
 * account's session (`SessionMismatchError`'s case) isn't the photo's fault.
 */
function isPermanentStatus(status: number | undefined): boolean {
  return status !== undefined && status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);
}

/** Split from `uploadGarmentPhoto` so the integration tests drive the same call without expo-file-system. */
export async function uploadGarmentPhotoBytes(
  userId: string,
  garmentId: string,
  variant: PhotoVariant,
  bytes: Uint8Array<ArrayBuffer>,
  client: Client = supabase,
): Promise<void> {
  // An exact ArrayBuffer, not a view into a pooled buffer: React Native's fetch sends it as-is.
  const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const { error } = await client.storage
    .from(BUCKET)
    .upload(garmentPhotoPath(userId, garmentId, variant), body, { contentType: 'image/webp', upsert: true });
  if (error === null) {
    return;
  }
  const status = storageStatus(error);
  if (isPermanentStatus(status)) {
    throw new PermanentUploadError(`photo upload rejected (${String(status)})`, { cause: error });
  }
  throw error;
}

/** Uploads the WebP at `fileUri` as the garment's `variant`; a rejected (4xx) upload throws `PermanentUploadError`. */
export async function uploadGarmentPhoto(
  userId: string,
  garmentId: string,
  variant: PhotoVariant,
  fileUri: string,
  client: Client = supabase,
): Promise<void> {
  const bytes = await new File(fileUri).bytes();
  await uploadGarmentPhotoBytes(userId, garmentId, variant, bytes, client);
}

/**
 * Stating the owner makes RLS reject the insert (42501, thrown so the queue retries) if another account
 * signed in meanwhile, instead of filing the garment under it. An existing row is left alone, so a
 * commit retried after a lost response is harmless; `details` ride in the same insert.
 */
export async function insertGarment(
  id: string,
  userId: string,
  details: GarmentDetails | null = null,
  client: Client = supabase,
): Promise<void> {
  const { error } = await client
    .from('garments')
    .upsert({ id, user_id: userId, ...insertableDetails(details) }, { onConflict: 'id', ignoreDuplicates: true });
  if (error !== null) {
    throw error;
  }
}

/** Marks a replaced photo as new, so cached images keyed by `photo_version` are refetched. */
export async function bumpPhotoVersion(
  garment: Pick<Garment, 'id' | 'photo_version'>,
  client: Client = supabase,
): Promise<void> {
  const { error } = await client
    .from('garments')
    .update({ photo_version: garment.photo_version + 1 })
    .eq('id', garment.id);
  if (error !== null) {
    throw error;
  }
}

const reachedRow = ({ data }: RequestOutcome): boolean => Array.isArray(data) && data.length > 0;

export function updateGarment(id: string, patch: GarmentPatch, client: Client = supabase): Promise<RequestResult> {
  return runRequest(() => client.from('garments').update(patch).eq('id', id).select('id'), reachedRow);
}

/** Saves the reviewed attributes and stamps `reviewed_at` with the server's clock (`'now'`). */
export function confirmReview(id: string, patch: GarmentPatch, client: Client = supabase): Promise<RequestResult> {
  return runRequest(
    () =>
      client
        .from('garments')
        .update({ ...patch, reviewed_at: 'now' })
        .eq('id', id)
        .select('id'),
    reachedRow,
  );
}

/**
 * Photos first, so a failure part-way leaves the row for a retry instead of orphaning invisible photos.
 * A missing object or row counts as deleted.
 */
export function deleteGarment(userId: string, id: string, client: Client = supabase): Promise<RequestResult> {
  return runRequest(async () => {
    const removed = await client.storage
      .from(BUCKET)
      .remove([garmentPhotoPath(userId, id, 'full'), garmentPhotoPath(userId, id, 'thumb')]);
    if (removed.error !== null) {
      // No HTTP status means the request never got a response, i.e. the network failed.
      return { error: {}, status: removed.error.status ?? 0 };
    }
    return client.from('garments').delete().eq('id', id);
  });
}

/** Ids per bulk update: 100 uuids keep the request line under the gateway's 8 KB. */
export const BULK_CHUNK = 100;
const DELETE_CONCURRENCY = 3;

/** A bulk write's outcome: what it reached, what it didn't, and the first failure's kind. */
export type BulkResult = { done: string[]; failed: string[]; error: RequestError | null };

/**
 * One RLS-covered `update … where id in (…)` per chunk: atomic per chunk, no new RPC
 * (docs/api.md#tables-the-app-reads-and-writes). An id the update didn't reach (deleted, or another
 * account's) is failed; offline, the rest isn't sent.
 */
export async function updateGarments(
  ids: readonly string[],
  patch: GarmentPatch,
  client: Client = supabase,
): Promise<BulkResult> {
  const result: BulkResult = { done: [], failed: [], error: null };
  for (let start = 0; start < ids.length; start += BULK_CHUNK) {
    const chunk = ids.slice(start, start + BULK_CHUNK);
    if (result.error === 'network') {
      result.failed.push(...chunk);
      continue;
    }
    let reached = new Set<string>();
    const outcome = await runRequest(async () => {
      const response = await client.from('garments').update(patch).in('id', chunk).select('id');
      reached = new Set(response.data?.map((row) => row.id) ?? []);
      return response;
    });
    if (!outcome.ok) {
      result.failed.push(...chunk);
      result.error ??= outcome.error;
      continue;
    }
    for (const id of chunk) {
      if (reached.has(id)) {
        result.done.push(id);
      } else {
        result.failed.push(id);
        result.error ??= 'unknown';
      }
    }
  }
  return result;
}

/** `deleteGarment` for each garment (photos first), a few at a time; results keep the ids' order. */
export async function deleteGarments(userId: string, ids: readonly string[], client: Client = supabase): Promise<BulkResult> {
  const outcomes = new Map<string, RequestResult>();
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < ids.length) {
      const id = ids.at(next);
      next += 1;
      if (id !== undefined) outcomes.set(id, await deleteGarment(userId, id, client));
    }
  };
  await Promise.all(Array.from({ length: Math.min(DELETE_CONCURRENCY, ids.length) }, worker));
  const result: BulkResult = { done: [], failed: [], error: null };
  for (const id of ids) {
    const outcome = outcomes.get(id);
    if (outcome?.ok === true) {
      result.done.push(id);
    } else {
      result.failed.push(id);
      result.error ??= outcome?.ok === false ? outcome.error : 'unknown';
    }
  }
  return result;
}
