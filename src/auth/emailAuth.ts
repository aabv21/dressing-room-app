import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { clearPersistedAuth, createDetachedClient, readStoredSession, supabase } from '../lib/supabase';
import type { Database } from '../lib/database.types';
import { toAuthErrorKey } from './errors';
import type { AuthErrorKey } from './errors';

export type Result = { ok: true } | { ok: false; error: AuthErrorKey };

/**
 * With email confirmations off, `signUp` returns a session that `AuthProvider` picks up. With them on,
 * there is none until the emailed code is entered (`verifySignUpCode`), so `needsConfirmation` sends the
 * screen to the code; an address already confirmed gets the same answer and no email.
 */
export type SignUpResult = { ok: true; needsConfirmation: boolean } | { ok: false; error: AuthErrorKey };

export type Client = SupabaseClient<Database>;

/** GoTrue's wording when the address asked again within `[auth.email].max_frequency`. */
export const RESEND_WINDOW = /only request this after/i;

/**
 * No Apple/Google imports (unlike `socialAuth.ts`), so this module loads under plain Node in the
 * `integration` Jest project. `client` defaults to the `supabase` singleton; tests pass their own.
 * The hourly email cap sends no confirmation and lasts a while; the resend window passes in seconds.
 * `captchaToken`, here and on the other covered calls, is one fresh Turnstile token (`src/auth/captcha/`), or none.
 */
export async function signUpWithEmail(
  email: string,
  password: string,
  client: Client = supabase,
  captchaToken?: string,
): Promise<SignUpResult> {
  const { data, error } = await client.auth.signUp(
    captchaToken === undefined ? { email, password } : { email, password, options: { captchaToken } },
  );
  if (error !== null) {
    if (error.code === 'over_email_send_rate_limit' && !RESEND_WINDOW.test(error.message)) {
      return { ok: false, error: 'auth.error.tooManyEmails' };
    }
    return { ok: false, error: toAuthErrorKey(error) };
  }
  return { ok: true, needsConfirmation: data.session === null };
}

export async function signInWithEmail(
  email: string,
  password: string,
  client: Client = supabase,
  captchaToken?: string,
): Promise<Result> {
  const { error } = await client.auth.signInWithPassword(
    captchaToken === undefined ? { email, password } : { email, password, options: { captchaToken } },
  );
  if (error !== null) {
    return { ok: false, error: toAuthErrorKey(error) };
  }
  return { ok: true };
}

/**
 * `{ ok: true }` for an unknown email (Supabase never reveals one) and inside the address's resend
 * window (a code went out moments ago). GoTrue sends the same `over_email_send_rate_limit` at the
 * hourly cap `[auth.rate_limit].email_sent`, when nothing goes out: that, or any wording this app
 * doesn't know, says too many codes. Other failures, e.g. `over_request_rate_limit`, surface.
 */
export async function requestPasswordReset(email: string, client: Client = supabase, captchaToken?: string): Promise<Result> {
  const { error } = await (captchaToken === undefined
    ? client.auth.resetPasswordForEmail(email)
    : client.auth.resetPasswordForEmail(email, { captchaToken }));
  if (error === null || error.code === 'user_not_found') return { ok: true };
  if (error.code === 'over_email_send_rate_limit') {
    return RESEND_WINDOW.test(error.message) ? { ok: true } : { ok: false, error: 'auth.error.tooManyCodes' };
  }
  return { ok: false, error: toAuthErrorKey(error) };
}

/**
 * The client the sign-up code is checked on: its session stays in memory, unseen by `AuthProvider`, until
 * `startSession`, so the account's password is set before anything signs in (docs/app.md#the-sign-up-code).
 */
export function newSignUpVerifier(): Client {
  return createDetachedClient();
}

/** The emailed sign-up code, on `verifier`; Auth answers with the account's first session. */
export async function verifySignUpCode(
  email: string,
  code: string,
  verifier: Client,
): Promise<{ ok: true; session: Session } | { ok: false; error: AuthErrorKey }> {
  const { data, error } = await verifier.auth.verifyOtp({ email, token: code, type: 'email' });
  if (error !== null) return { ok: false, error: toAuthErrorKey(error) };
  return data.session === null ? { ok: false, error: 'auth.error.unknown' } : { ok: true, session: data.session };
}

/**
 * Makes the password typed at sign-up the account's. Auth keeps the first password of an address signed up
 * twice before its code, which may be someone else's; the same password again is already the account's.
 */
export async function claimSignUpPassword(password: string, verifier: Client): Promise<Result> {
  const { error } = await verifier.auth.updateUser({ password });
  return error === null || error.code === 'same_password' ? { ok: true } : { ok: false, error: toAuthErrorKey(error) };
}

/** Hands a verified session to the app's client, which tells `AuthProvider`: the guard then moves on. */
export async function startSession(session: Session, client: Client = supabase): Promise<Result> {
  const { error } = await client.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
  return error === null ? { ok: true } : { ok: false, error: toAuthErrorKey(error) };
}

/**
 * A new sign-up code. Read like the reset: an unknown or already confirmed address and the resend window
 * answer ok (Auth sends nothing, or sent one moments ago); the hourly cap is `tooManyEmails`, as at sign-up.
 */
export async function resendSignUpCode(email: string, client: Client = supabase, captchaToken?: string): Promise<Result> {
  const { error } = await client.auth.resend(
    captchaToken === undefined ? { type: 'signup', email } : { type: 'signup', email, options: { captchaToken } },
  );
  if (error === null) return { ok: true };
  if (error.code === 'over_email_send_rate_limit') {
    return RESEND_WINDOW.test(error.message) ? { ok: true } : { ok: false, error: 'auth.error.tooManyEmails' };
  }
  return { ok: false, error: toAuthErrorKey(error) };
}

/**
 * A failed `updateUser` signs out locally (global would revoke other devices) so a retry starts clean.
 * NOTE: a kill mid-reset signs in without a new password (the code proved ownership); upgrade: flag it, sign out on launch.
 */
export async function confirmPasswordReset(
  email: string,
  code: string,
  newPassword: string,
  client: Client = supabase,
): Promise<Result> {
  const { error: verifyError } = await client.auth.verifyOtp({ email, token: code, type: 'recovery' });
  if (verifyError !== null) {
    return { ok: false, error: toAuthErrorKey(verifyError) };
  }

  const { error: updateError } = await client.auth.updateUser({ password: newPassword });
  if (updateError !== null) {
    await client.auth.signOut({ scope: 'local' });
    return { ok: false, error: toAuthErrorKey(updateError) };
  }
  return { ok: true };
}

async function signOutWithScope(client: Client, scope?: 'local'): Promise<Result> {
  try {
    const { error } = await (scope === undefined ? client.auth.signOut() : client.auth.signOut({ scope }));
    return error === null ? { ok: true } : { ok: false, error: toAuthErrorKey(error) };
  } catch (error) {
    return { ok: false, error: toAuthErrorKey(error) };
  }
}

/**
 * Global scope revokes the refresh tokens; offline it falls back to local. With an expired token
 * supabase-js gives up refreshing without clearing, so the stored session is deleted and the local
 * sign-out retried, which emits SIGNED_OUT (after up to ~30 s of refresh retries).
 * NOTE: the refresh token stays valid on the server until it expires; upgrade: retry the revoke on next sign-in. */
export async function signOut(client: Client = supabase, clearStoredAuth: () => void = clearPersistedAuth): Promise<Result> {
  const result = await signOutWithScope(client);
  if (result.ok || result.error !== 'auth.error.network') {
    return result;
  }
  const local = await signOutWithScope(client, 'local');
  if (local.ok || local.error !== 'auth.error.network') {
    return local;
  }
  clearStoredAuth();
  return signOutWithScope(client, 'local');
}

/**
 * Local sign-out after the account was deleted (Auth now rejects its tokens). Never fails: when
 * supabase-js can't finish, the stored session is deleted directly and the local sign-out retried.
 */
export async function signOutLocally(
  client: Client = supabase,
  clearStoredAuth: () => void = clearPersistedAuth,
): Promise<void> {
  const local = await signOutWithScope(client, 'local');
  if (local.ok) {
    return;
  }
  clearStoredAuth();
  await signOutWithScope(client, 'local');
}

/**
 * The stored session's user, read with no request. A deletion that outlives its screen checks it so it
 * never acts on another account that signed in meanwhile.
 */
export function storedSessionUserId(
  read: () => { userId: string } | null = readStoredSession,
): string | null {
  return read()?.userId ?? null;
}
