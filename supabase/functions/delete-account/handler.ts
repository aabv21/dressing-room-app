// Deletes the caller's account; the steps (0–4) and why a retry is safe: docs/database.md,
// "Account deletion and data export". The uid is always the verified JWT's `sub`. Logs carry outcome words only.

import { appleClient, revokeToken } from '../_shared/apple.ts';
import type { AppleEnv, SupabaseEnv } from '../_shared/env.ts';
import { isRecord } from '../_shared/guards.ts';
import { callerOf, fetchWithDeadline, reply } from '../_shared/http.ts';
import { listUserObjects, removeObjects } from '../_shared/photoStore.ts';
import { restJson, restRows, serviceHeaders, UpstreamError, userHeaders } from '../_shared/rest.ts';

export type DeleteAccountDeps = { env: SupabaseEnv; apple: AppleEnv | null; fetch: typeof fetch; now?: () => number };

// This function's storage limits are the photo store's.
export { LIST_CONCURRENCY, LIST_PAGE, REMOVE_CHUNK } from '../_shared/photoStore.ts';

type Revoke = 'revoked' | 'revoke_failed' | 'no_token' | 'skipped';

/** Each Auth call, the body included. */
export const AUTH_TIMEOUT_MS = 10_000;

/**
 * False only on Auth's `user_not_found`. Throws on anything else, a bare 404 included (a misrouted
 * gateway answers 404 too), so nothing is reported deleted on an answer that can't be trusted.
 */
async function callerExists(env: SupabaseEnv, fetchFn: typeof fetch, auth: string, userId: string): Promise<boolean> {
  const response = await fetchWithDeadline(fetchFn, `${env.supabaseUrl}/auth/v1/user`, { headers: userHeaders(env, auth) }, AUTH_TIMEOUT_MS);
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (isRecord(body) && body.error_code === 'user_not_found') return false;
  if (!response.ok) throw new UpstreamError(`auth user: HTTP ${String(response.status)}`);
  if (!isRecord(body) || typeof body.id !== 'string' || body.id.toLowerCase() !== userId) {
    throw new UpstreamError('auth user: not the caller');
  }
  return true;
}

/**
 * Revokes each of the caller's stored Apple tokens (one per client kind) with the client id that issued it, since
 * Apple refuses any other. Never throws, so the deletion always goes on; one token that can't be revoked (a web one
 * without a Services ID, a refusal) doesn't stop the others and makes the outcome `revoke_failed`.
 */
async function revokeApple(deps: DeleteAccountDeps, userId: string, now: number): Promise<Revoke> {
  if (deps.apple === null) return 'skipped';
  let rows: unknown[];
  try {
    rows = await restRows(
      deps.fetch,
      `${deps.env.supabaseUrl}/rest/v1/apple_tokens?select=refresh_token,client_kind&user_id=eq.${userId}`,
      serviceHeaders(deps.env),
    );
  } catch {
    return 'revoke_failed';
  }
  let revoked = 0;
  let failed = 0;
  for (const row of rows) {
    const refreshToken = isRecord(row) ? row.refresh_token : undefined;
    if (typeof refreshToken !== 'string' || refreshToken === '') continue;
    const client = appleClient(deps.apple, isRecord(row) && row.client_kind === 'web' ? 'web' : 'native');
    if (client !== null && (await revokeToken(client, deps.fetch, refreshToken, now))) revoked += 1;
    else failed += 1;
  }
  if (failed > 0) return 'revoke_failed';
  return revoked > 0 ? 'revoked' : 'no_token';
}

/**
 * Takes the user out of their household before the auth user goes: the oldest member takes over or the household
 * dissolves, and borrowed pieces come back (docs/database.md#household-mode). Throws unless it answers.
 */
async function releaseHousehold(env: SupabaseEnv, fetchFn: typeof fetch, userId: string): Promise<void> {
  const outcome = await restJson(fetchFn, `${env.supabaseUrl}/rest/v1/rpc/release_household`, {
    method: 'POST',
    headers: { ...serviceHeaders(env), 'content-type': 'application/json' },
    body: JSON.stringify({ p_user_id: userId }),
  });
  if (outcome !== 'released' && outcome !== 'not_member') throw new UpstreamError('release_household: unexpected answer');
}

/** Deletes the auth user: true when this call deleted it, false on a 404 (an earlier attempt did). */
async function deleteUser(env: SupabaseEnv, fetchFn: typeof fetch, userId: string): Promise<boolean> {
  const response = await fetchWithDeadline(
    fetchFn,
    `${env.supabaseUrl}/auth/v1/admin/users/${userId}`,
    { method: 'DELETE', headers: serviceHeaders(env) },
    AUTH_TIMEOUT_MS,
  );
  if (response.status === 404) return false;
  if (!response.ok) throw new UpstreamError(`admin delete: HTTP ${String(response.status)}`);
  return true;
}

/** Lists and removes every object under `{uid}/`. */
async function sweepStorage(env: SupabaseEnv, fetchFn: typeof fetch, userId: string): Promise<void> {
  await removeObjects(env, fetchFn, await listUserObjects(env, fetchFn, userId));
}

export async function handleDeleteAccount(request: Request, deps: DeleteAccountDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  if (request.method !== 'POST') return reply('invalid', 405, { error: 'method_not_allowed' });
  const caller = callerOf(request);
  if (caller === null) return reply('invalid', 401, { error: 'unauthorized' });
  const { auth, userId } = caller;

  const { env, fetch: fetchFn } = deps;
  try {
    if (!(await callerExists(env, fetchFn, auth, userId))) {
      await sweepStorage(env, fetchFn, userId);
      return reply('already_deleted', 200, { outcome: 'deleted' });
    }
  } catch {
    return reply('error', 500, { error: 'internal' });
  }
  try {
    await sweepStorage(env, fetchFn, userId);
  } catch {
    return reply('error', 500, { error: 'internal' });
  }
  const revoke = await revokeApple(deps, userId, now());
  try {
    await releaseHousehold(env, fetchFn, userId);
    if (!(await deleteUser(env, fetchFn, userId))) {
      await sweepStorage(env, fetchFn, userId);
      return reply('already_deleted', 200, { outcome: 'deleted' }, { revoke });
    }
  } catch {
    return reply('error', 500, { error: 'internal' }, { revoke });
  }
  try {
    await sweepStorage(env, fetchFn, userId);
  } catch {
    // Best effort: the user is gone either way, and a retry (step 0) sweeps again.
  }
  return reply('deleted', 200, { outcome: 'deleted' }, { revoke });
}
