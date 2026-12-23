// Stores the caller's own Apple refresh token for `delete-account` (docs/database.md, "Account deletion and
// data export"). Past the caller check it answers 200; never returns or logs the code, token or Apple id.

import { type AppleClientKind, appleClient, exchangeCode, revokeToken, validateRefreshToken } from '../_shared/apple.ts';
import type { AppleEnv, SupabaseEnv } from '../_shared/env.ts';
import { isRecord } from '../_shared/guards.ts';
import { callerOf, readJson, reply } from '../_shared/http.ts';
import { restJson, serviceHeaders, upsert } from '../_shared/rest.ts';

export type AppleTokenDeps = { env: SupabaseEnv; apple: AppleEnv | null; fetch: typeof fetch; now?: () => number };

export type AppleTokenOutcome =
  | 'stored'
  | 'skipped'
  | 'invalid'
  | 'exchange_failed'
  | 'identity_mismatch'
  | 'lookup_failed'
  | 'store_failed'
  | 'web_unconfigured';

/** Apple's authorization codes and refresh tokens are short; anything far longer isn't one. */
const MAX_VALUE_LENGTH = 2048;

/** iOS sends the sign-in's one-time `code`; Android's web sign-in the `refreshToken` Auth handed back. */
type Sent = { kind: 'native'; code: string } | { kind: 'web'; refreshToken: string };

const answer = (outcome: AppleTokenOutcome, kind: AppleClientKind | null): Response =>
  reply(outcome, 200, { outcome }, kind === null ? {} : { kind });

/** A trimmed, plausible value, or null. */
function usable(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' || trimmed.length > MAX_VALUE_LENGTH ? null : trimmed;
}

/** Exactly one of `code` and `refreshToken`; null for anything else. */
async function readSent(request: Request): Promise<Sent | null> {
  const body = await readJson(request);
  if (!isRecord(body) || ('code' in body && 'refreshToken' in body)) return null;
  const code = usable(body.code);
  if (code !== null) return { kind: 'native', code };
  const refreshToken = usable(body.refreshToken);
  return refreshToken === null ? null : { kind: 'web', refreshToken };
}

/**
 * The caller's Apple user ids (`auth.identities` rows with provider `apple`; GoTrue's `id` is the
 * provider's user id), read with the service role. Throws when the read fails or isn't the caller.
 */
async function appleIdentities(env: SupabaseEnv, fetchFn: typeof fetch, userId: string): Promise<string[]> {
  const user = await restJson(fetchFn, `${env.supabaseUrl}/auth/v1/admin/users/${userId}`, { headers: serviceHeaders(env) });
  if (!isRecord(user) || typeof user.id !== 'string' || user.id.toLowerCase() !== userId || !Array.isArray(user.identities)) {
    throw new Error('admin user: unexpected answer');
  }
  return (user.identities as unknown[]).flatMap((identity) =>
    isRecord(identity) && identity.provider === 'apple' && typeof identity.id === 'string' ? [identity.id] : [],
  );
}

/** Whether the caller's Apple identities satisfy `owns`; null when they can't be read. */
async function belongsToCaller(
  env: SupabaseEnv,
  fetchFn: typeof fetch,
  userId: string,
  owns: (identities: readonly string[]) => boolean,
): Promise<boolean | null> {
  try {
    return owns(await appleIdentities(env, fetchFn, userId));
  } catch {
    return null;
  }
}

/** The id_token's Apple user must be one of the caller's. */
const namedBy =
  (subject: string | null) =>
  (identities: readonly string[]): boolean =>
    subject !== null && identities.includes(subject);

/** Stores the token, tagged with the client that issued it, when `owns` holds; the outcome either way. */
async function keepIfOwned(
  env: SupabaseEnv,
  fetchFn: typeof fetch,
  userId: string,
  token: { refreshToken: string; kind: AppleClientKind },
  owns: (identities: readonly string[]) => boolean,
): Promise<AppleTokenOutcome> {
  const owned = await belongsToCaller(env, fetchFn, userId, owns);
  if (owned === null) return 'lookup_failed';
  if (!owned) return 'identity_mismatch';
  // The key is (user_id, client_kind): a sign-in replaces only its own platform's token, and deletion revokes both.
  const row = { user_id: userId, refresh_token: token.refreshToken, client_kind: token.kind };
  return (await upsert(env, fetchFn, 'apple_tokens', row)) ? 'stored' : 'store_failed';
}

/** What became of the token, and the token itself once Apple issued or accepted one (null before). */
type Kept = { outcome: AppleTokenOutcome; refreshToken: string | null };

/** iOS: exchange the code under the bundle id; the exchange's id_token must name one of the caller's Apple users. */
async function keepNativeToken(deps: AppleTokenDeps, client: AppleEnv, userId: string, code: string, now: number): Promise<Kept> {
  const tokens = await exchangeCode(client, deps.fetch, code, now);
  if (tokens === null) return { outcome: 'exchange_failed', refreshToken: null };
  const { refreshToken } = tokens;
  const outcome = await keepIfOwned(deps.env, deps.fetch, userId, { refreshToken, kind: 'native' }, namedBy(tokens.subject));
  return { outcome, refreshToken };
}

/**
 * Android: Apple's `refresh_token` grant under the Services ID proves the token is live. Without an id_token
 * in the answer, any Apple identity of the caller's is enough (docs/database.md, "Account deletion and data export").
 */
async function keepWebToken(deps: AppleTokenDeps, client: AppleEnv, userId: string, refreshToken: string, now: number): Promise<Kept> {
  const check = await validateRefreshToken(client, deps.fetch, refreshToken, now);
  if (check === null) return { outcome: 'exchange_failed', refreshToken: null };
  const owns = check.idToken ? namedBy(check.subject) : (identities: readonly string[]) => identities.length > 0;
  return { outcome: await keepIfOwned(deps.env, deps.fetch, userId, { refreshToken, kind: 'web' }, owns), refreshToken };
}

export async function handleAppleToken(request: Request, deps: AppleTokenDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  if (request.method !== 'POST') return reply('method_not_allowed', 405, { error: 'method_not_allowed' });
  const caller = callerOf(request);
  if (caller === null) return reply('unauthorized', 401, { error: 'unauthorized' });
  const { userId } = caller;

  const sent = await readSent(request);
  if (sent === null) return answer('invalid', null);
  if (deps.apple === null) return answer('skipped', sent.kind);
  const client = appleClient(deps.apple, sent.kind);
  if (client === null) return answer('web_unconfigured', sent.kind);

  const kept =
    sent.kind === 'web'
      ? await keepWebToken(deps, client, userId, sent.refreshToken, now())
      : await keepNativeToken(deps, client, userId, sent.code, now());
  // A token this account doesn't keep shouldn't stay live with Apple; a failed revoke changes nothing.
  if (kept.outcome !== 'stored' && kept.refreshToken !== null) await revokeToken(client, deps.fetch, kept.refreshToken, now());
  return answer(kept.outcome, sent.kind);
}
