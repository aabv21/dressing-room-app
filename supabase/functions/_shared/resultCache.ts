// The per-user result caches (rating, lucky list, For you, trip), read and written with the service
// role; a failed read just recomputes and a failed write is ignored.

import type { ServiceEnv } from './env.ts';
import { isRecord } from './guards.ts';
import { fetchWithDeadline } from './http.ts';
import { POSTGREST_TIMEOUT_MS, restRows, serviceHeaders, upsert } from './rest.ts';

type FetchFn = typeof fetch;

export type ResultCache = 'rating_cache' | 'lucky_cache' | 'for_you_cache' | 'trip_cache';

/** How long a `degraded: true` result (a fallback, a skipped or failed step) is served from the cache. */
export const DEGRADED_TTL_MS = 60 * 60 * 1000;

/** A stored cache row: the result as stored (marker included) and its `created_at` in ms, null when unreadable. */
export type CacheRow = { result: unknown; createdAt: number | null };

/** The first row a cache read answered, or null when there is none or any request fails. */
async function firstCacheRow(fetchFn: FetchFn, url: string, env: ServiceEnv): Promise<CacheRow | null> {
  try {
    const [row] = await restRows(fetchFn, url, serviceHeaders(env));
    if (!isRecord(row) || row.result === undefined || row.result === null) return null;
    const createdAt = typeof row.created_at === 'string' ? Date.parse(row.created_at) : Number.NaN;
    return { result: row.result, createdAt: Number.isNaN(createdAt) ? null : createdAt };
  } catch {
    return null;
  }
}

/** The stored row for `key` whatever its age, or null on a miss or any error. */
export function cacheRead(
  env: ServiceEnv,
  fetchFn: FetchFn,
  table: ResultCache,
  userId: string,
  key: string,
): Promise<CacheRow | null> {
  return firstCacheRow(
    fetchFn,
    `${env.supabaseUrl}/rest/v1/${table}?select=result,created_at&user_id=eq.${userId}&cache_key=eq.${encodeURIComponent(key)}`,
    env,
  );
}

/** The user's most recently written row, whatever its key or age; null when there is none or on any error. */
export function cacheReadNewest(
  env: ServiceEnv,
  fetchFn: FetchFn,
  table: ResultCache,
  userId: string,
): Promise<CacheRow | null> {
  return firstCacheRow(
    fetchFn,
    `${env.supabaseUrl}/rest/v1/${table}?select=result,created_at&user_id=eq.${userId}&order=created_at.desc&limit=1`,
    env,
  );
}

/** A hit: within `maxAgeMs`, and `DEGRADED_TTL_MS` when degraded; an unknown age is fresh only with neither limit. */
export function cacheFresh(row: CacheRow, now: number, maxAgeMs: number = Number.POSITIVE_INFINITY): boolean {
  const degraded = isRecord(row.result) && row.result.degraded === true;
  const limit = Math.min(maxAgeMs, degraded ? DEGRADED_TTL_MS : Number.POSITIVE_INFINITY);
  if (limit === Number.POSITIVE_INFINITY) return true;
  return row.createdAt !== null && now - row.createdAt <= limit;
}

/**
 * The cached `result`, or null on a miss or any error (a failed read just recomputes). A degraded
 * result expires after `DEGRADED_TTL_MS` (or of unknown age); others never do. Callers strip the marker.
 */
export async function cacheGet(env: ServiceEnv, fetchFn: FetchFn, table: ResultCache, userId: string, key: string): Promise<unknown> {
  const row = await cacheRead(env, fetchFn, table, userId, key);
  return row !== null && cacheFresh(row, Date.now()) ? row.result : null;
}

/**
 * False (never a throw) when the write fails. `created_at` is sent explicitly: a merge-duplicates
 * upsert only updates the columns sent, so a recomputed entry would keep its old age.
 */
export function cachePut(
  env: ServiceEnv,
  fetchFn: FetchFn,
  table: ResultCache,
  userId: string,
  key: string,
  result: unknown,
  now: number = Date.now(),
): Promise<boolean> {
  return upsert(env, fetchFn, table, {
    user_id: userId,
    cache_key: key,
    result,
    created_at: new Date(now).toISOString(),
  });
}

/** Deletes the user's rows under every key but `keep`; best effort, so a failure is ignored. */
export async function cachePrune(
  env: ServiceEnv,
  fetchFn: FetchFn,
  table: ResultCache,
  userId: string,
  keep: string,
): Promise<void> {
  try {
    const filter = `user_id=eq.${userId}&cache_key=neq.${encodeURIComponent(keep)}`;
    await fetchWithDeadline(
      fetchFn,
      `${env.supabaseUrl}/rest/v1/${table}?${filter}`,
      { method: 'DELETE', headers: { ...serviceHeaders(env), prefer: 'return=minimal' } },
      POSTGREST_TIMEOUT_MS,
    );
  } catch {
    // A row left behind is only an older entry; the next write prunes it again.
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
