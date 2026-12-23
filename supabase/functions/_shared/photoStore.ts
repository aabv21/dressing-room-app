// The functions' only path to the `garments` bucket (service role; a test bans `/storage/v1/`
// elsewhere). Paths, limits and missing-object handling: docs/database.md, the `garments` bucket.

import type { ServiceEnv } from './env.ts';
import { isRecord, UUID } from './guards.ts';
import { fetchWithDeadline, mapLimit } from './http.ts';
import { restJson, serviceHeaders, UpstreamError } from './rest.ts';

export type StorageEnv = ServiceEnv;

export type PhotoKind = 'full' | 'thumb';

export const PHOTO_KINDS = ['full', 'thumb'] as const satisfies readonly PhotoKind[];

const BUCKET = 'garments';
/** Storage's list page size. */
export const LIST_PAGE = 1000;
/** The most paths one remove call takes. */
export const REMOVE_CHUNK = 1000;
/** Folder listings in flight at once. */
export const LIST_CONCURRENCY = 5;
/** The most paths one batch-sign call takes. */
export const SIGN_CHUNK = 500;
/** Every Storage call, the body included. */
// NOTE: a 1000-object remove can outlast this (the function answers 500; a retry recovers); upgrade: smaller batches.
export const STORAGE_TIMEOUT_MS = 10_000;

const storageUrl = (env: StorageEnv, route: string): string => `${env.supabaseUrl}/storage/v1/${route}`;

/** An object path as a URL path, each segment encoded (photo paths are uuids and pass unchanged). */
const encodePath = (path: string): string => path.split('/').map(encodeURIComponent).join('/');

function assertUuid(id: string, what: string): void {
  if (!UUID.test(id)) throw new Error(`photoStore: ${what} is not a uuid`);
}

/** `{uid}/{garmentId}/{kind}.webp`; throws when either id isn't a uuid. */
export function photoPath(userId: string, garmentId: string, kind: PhotoKind): string {
  assertUuid(userId, 'user id');
  assertUuid(garmentId, 'garment id');
  return `${userId}/${garmentId}/${kind}.webp`;
}

/** `{uid}/wears/{wearId}/{kind}.webp`, a diary outfit photo; throws when either id isn't a uuid. */
export function wearPhotoPath(userId: string, wearId: string, kind: PhotoKind): string {
  assertUuid(userId, 'user id');
  assertUuid(wearId, 'wear id');
  return `${userId}/wears/${wearId}/${kind}.webp`;
}

/** `{uid}/wishlist/{itemId}/{kind}.webp`, a saved check's photo; throws when either id isn't a uuid. */
export function wishlistPhotoPath(userId: string, itemId: string, kind: PhotoKind): string {
  assertUuid(userId, 'user id');
  assertUuid(itemId, 'wishlist item id');
  return `${userId}/wishlist/${itemId}/${kind}.webp`;
}

/** `{uid}/polls/{pollId}/{n}.webp`, option n's image (1 to 4); throws on a non-uuid id or another n. */
export function pollImagePath(userId: string, pollId: string, position: number): string {
  assertUuid(userId, 'user id');
  assertUuid(pollId, 'poll id');
  if (!Number.isInteger(position) || position < 1 || position > 4) throw new Error('photoStore: poll option out of range');
  return `${userId}/polls/${pollId}/${String(position)}.webp`;
}

/** True when a non-2xx Storage answer means the object doesn't exist. */
async function isNotFound(response: Response): Promise<boolean> {
  if (response.status === 404) return true;
  if (response.status !== 400) return false;
  try {
    const body: unknown = await response.json();
    return isRecord(body) && body.statusCode === '404';
  } catch {
    return false;
  }
}

/**
 * One level under `prefix` (ending in `/`): files by path, folders by prefix. Paged until an empty
 * page: a short page doesn't prove the end, since the server may cap a page below `LIST_PAGE`.
 */
async function listLevel(env: StorageEnv, fetchFn: typeof fetch, prefix: string): Promise<{ files: string[]; folders: string[] }> {
  const files: string[] = [];
  const folders: string[] = [];
  for (let offset = 0; ; ) {
    const page = await restJson(
      fetchFn,
      storageUrl(env, `object/list/${BUCKET}`),
      {
        method: 'POST',
        headers: { ...serviceHeaders(env), 'content-type': 'application/json' },
        body: JSON.stringify({ prefix, limit: LIST_PAGE, offset, sortBy: { column: 'name', order: 'asc' } }),
      },
      STORAGE_TIMEOUT_MS,
    );
    if (!Array.isArray(page)) throw new UpstreamError('storage list: not an array');
    if (page.length === 0) return { files, folders };
    offset += page.length;
    for (const entry of page as unknown[]) {
      if (!isRecord(entry) || typeof entry.name !== 'string' || entry.name === '' || entry.name.includes('/')) {
        throw new UpstreamError('storage list: unexpected entry');
      }
      if (entry.id === null) folders.push(`${prefix}${entry.name}/`);
      else files.push(`${prefix}${entry.name}`);
    }
  }
}

/** Every object path under `prefix`; Storage lists one level at a time (a folder has a null `id`). */
async function listObjects(env: StorageEnv, fetchFn: typeof fetch, prefix: string): Promise<string[]> {
  const { files, folders } = await listLevel(env, fetchFn, prefix);
  const nested = await mapLimit(folders, LIST_CONCURRENCY, (folder) => listObjects(env, fetchFn, folder));
  return [...files, ...nested.flat()];
}

/** Throws when any listing fails. */
export async function listUserObjects(env: StorageEnv, fetchFn: typeof fetch, userId: string): Promise<string[]> {
  assertUuid(userId, 'user id');
  return listObjects(env, fetchFn, `${userId}/`);
}

/** The files directly in one poll's folder (never deeper); throws when the listing fails. */
export async function listPollImages(env: StorageEnv, fetchFn: typeof fetch, userId: string, pollId: string): Promise<string[]> {
  assertUuid(userId, 'user id');
  assertUuid(pollId, 'poll id');
  return (await listLevel(env, fetchFn, `${userId}/polls/${pollId}/`)).files;
}

/** Removes `paths`, `REMOVE_CHUNK` per call, in order; throws at the first chunk that fails. */
export async function removeObjects(env: StorageEnv, fetchFn: typeof fetch, paths: readonly string[]): Promise<void> {
  for (let start = 0; start < paths.length; start += REMOVE_CHUNK) {
    const response = await fetchWithDeadline(
      fetchFn,
      storageUrl(env, `object/${BUCKET}`),
      {
        method: 'DELETE',
        headers: { ...serviceHeaders(env), 'content-type': 'application/json' },
        body: JSON.stringify({ prefixes: paths.slice(start, start + REMOVE_CHUNK) }),
      },
      STORAGE_TIMEOUT_MS,
    );
    if (!response.ok) throw new UpstreamError(`storage remove: HTTP ${String(response.status)}`);
  }
}

/** Storage's relative `signedURL` (`/object/sign/…?token=…`) as an absolute URL. */
const absoluteSignedUrl = (env: StorageEnv, signedURL: string): string => encodeURI(`${env.supabaseUrl}/storage/v1${signedURL}`);

/** Signed URLs by path, `SIGN_CHUNK` per call; a missing object is absent, a failed call throws. */
export async function signedUrls(
  env: StorageEnv,
  fetchFn: typeof fetch,
  paths: readonly string[],
  expiresInSeconds: number,
): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  for (let start = 0; start < paths.length; start += SIGN_CHUNK) {
    const answer = await restJson(
      fetchFn,
      storageUrl(env, `object/sign/${BUCKET}`),
      {
        method: 'POST',
        headers: { ...serviceHeaders(env), 'content-type': 'application/json' },
        body: JSON.stringify({ expiresIn: expiresInSeconds, paths: paths.slice(start, start + SIGN_CHUNK) }),
      },
      STORAGE_TIMEOUT_MS,
    );
    if (!Array.isArray(answer)) throw new UpstreamError('storage sign: not an array');
    for (const entry of answer as unknown[]) {
      // A path with no object comes back with an error and no URL.
      if (isRecord(entry) && typeof entry.path === 'string' && typeof entry.signedURL === 'string') {
        urls.set(entry.path, absoluteSignedUrl(env, entry.signedURL));
      }
    }
  }
  return urls;
}

/** The bytes stored at `path`; null when the object doesn't exist. */
export async function downloadObject(env: StorageEnv, fetchFn: typeof fetch, path: string): Promise<Uint8Array | null> {
  const response = await fetchWithDeadline(
    fetchFn,
    storageUrl(env, `object/${BUCKET}/${encodePath(path)}`),
    { headers: serviceHeaders(env) },
    STORAGE_TIMEOUT_MS,
  );
  if (!response.ok) {
    if (await isNotFound(response)) return null;
    throw new UpstreamError(`storage download: HTTP ${String(response.status)}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}
