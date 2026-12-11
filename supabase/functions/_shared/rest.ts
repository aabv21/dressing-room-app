// PostgREST calls the functions share: as the caller (RLS applies) or with the service role, each
// bounded by a deadline.

import type { ServiceEnv, SupabaseEnv } from './env.ts';
import { fetchWithDeadline } from './http.ts';

type FetchFn = typeof fetch;

/** Every PostgREST call; the database answers in milliseconds, so this only bounds a hung connection. */
export const POSTGREST_TIMEOUT_MS = 8_000;

export class UpstreamError extends Error {}

/** Headers for a request made as the caller: RLS applies. */
export function userHeaders(env: SupabaseEnv, auth: string): Record<string, string> {
  return { apikey: env.anonKey, authorization: auth };
}

/** Headers for a request made with the service role, which bypasses RLS. */
export function serviceHeaders(env: Pick<ServiceEnv, 'serviceRoleKey'>): Record<string, string> {
  return { apikey: env.serviceRoleKey, authorization: `Bearer ${env.serviceRoleKey}` };
}

/** One call's JSON answer, bounded by `timeoutMs` (a hung connection can't hold the function); throws on non-2xx. */
export async function restJson(fetchFn: FetchFn, url: string, init: RequestInit, timeoutMs = POSTGREST_TIMEOUT_MS): Promise<unknown> {
  const response = await fetchWithDeadline(fetchFn, url, init, timeoutMs);
  if (!response.ok) throw new UpstreamError(`HTTP ${String(response.status)}`);
  return (await response.json()) as unknown;
}

export async function restRows(fetchFn: FetchFn, url: string, headers: Record<string, string>): Promise<unknown[]> {
  const rows = await restJson(fetchFn, url, { headers });
  if (!Array.isArray(rows)) throw new UpstreamError('not an array');
  return rows as unknown[];
}

/** An insert that updates the row on a primary-key conflict. */
export async function upsert(
  env: ServiceEnv,
  fetchFn: FetchFn,
  table: string,
  row: Record<string, unknown>,
): Promise<boolean> {
  try {
    const response = await fetchWithDeadline(
      fetchFn,
      `${env.supabaseUrl}/rest/v1/${table}`,
      {
        method: 'POST',
        headers: {
          ...serviceHeaders(env),
          'content-type': 'application/json',
          prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(row),
      },
      POSTGREST_TIMEOUT_MS,
    );
    return response.ok;
  } catch {
    return false;
  }
}
