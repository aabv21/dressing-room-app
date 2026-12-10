// Profile's sign-in and security: how the account signs in, a new password (with a reauthentication
// code when the project asks for one) and a new email (docs/app.md#sign-in-and-security-srcauth).
import { isAuthError, type User } from '@supabase/supabase-js';

import { supabase } from '../lib/supabase';
import { type Client, RESEND_WINDOW, type Result } from './emailAuth';
import { type AuthErrorKey, toAuthErrorKey } from './errors';

export type SecurityState = {
  email: string | null;
  /** An email change waiting for its confirmation (GoTrue's `new_email`). */
  pendingEmail: string | null;
  /** Signs in with an email and password, so it may change them here. */
  hasPassword: boolean;
  providers: ('google' | 'apple')[];
};

function stateOf(user: User): SecurityState {
  // A session restored offline may carry no identities; app_metadata lists the providers too.
  const names = user.identities?.map((identity) => identity.provider) ?? user.app_metadata.providers ?? [];
  return {
    email: user.email ?? null,
    pendingEmail: user.new_email ?? null,
    hasPassword: names.includes('email'),
    providers: (['google', 'apple'] as const).filter((provider) => names.includes(provider)),
  };
}

/** From the server when it answers (a pending change confirmed by link shows up), else the stored session. */
export async function loadSecurityState(client: Client = supabase): Promise<SecurityState | null> {
  const { data, error } = await client.auth.getUser();
  if (error === null) return stateOf(data.user);
  const { data: stored } = await client.auth.getSession();
  return stored.session === null ? null : stateOf(stored.session.user);
}

/**
 * Whether "Change email" is offered: off until the owner has checked that the hosted Auth needs the
 * current address's code too (docs/owner-runbook.md#2-hosted-project). A failed read counts as off.
 */
export async function fetchEmailChangeEnabled(client: Client = supabase): Promise<boolean> {
  try {
    const { data, error } = await client.rpc('email_change_enabled');
    return error === null && data;
  } catch {
    return false;
  }
}

/** The hourly cap and the per-address resend window share a code; only the window passes soon. */
function sendErrorKey(error: unknown): AuthErrorKey {
  if (isAuthError(error) && error.code === 'over_email_send_rate_limit') {
    return RESEND_WINDOW.test(error.message) ? 'auth.error.rateLimited' : 'auth.error.tooManyCodes';
  }
  return toAuthErrorKey(error);
}

/**
 * `nonce` is the 6-digit reauthentication code, null on the first try. `needsCode`: hosted "Secure
 * password change" is on and the session is over 24 h old, so `sendReauthCode` and try again.
 */
export async function changePassword(
  password: string,
  nonce: string | null,
  client: Client = supabase,
): Promise<Result | { ok: false; error: 'needsCode' }> {
  const { error } = await client.auth.updateUser(nonce === null ? { password } : { password, nonce });
  if (error === null) return { ok: true };
  if (error.code === 'reauthentication_needed' || error.code === 'reauth_nonce_missing') return { ok: false, error: 'needsCode' };
  return { ok: false, error: toAuthErrorKey(error) };
}

/** Emails the signed-in user a 6-digit code (the "Reauthentication" template). */
export async function sendReauthCode(client: Client = supabase): Promise<Result> {
  const { error } = await client.auth.reauthenticate();
  return error === null ? { ok: true } : { ok: false, error: sendErrorKey(error) };
}

/**
 * Pending until a code is entered: one goes to the new address and, with "Secure email change" on, one
 * to the current address. `pending: false` only if Auth changed the address at once.
 */
export async function changeEmail(
  email: string,
  client: Client = supabase,
): Promise<{ ok: true; pending: boolean } | { ok: false; error: AuthErrorKey }> {
  const { data, error } = await client.auth.updateUser({ email });
  if (error !== null) return { ok: false, error: sendErrorKey(error) };
  return { ok: true, pending: data.user.email?.toLowerCase() !== email.toLowerCase() };
}

/**
 * One code from either email: the new address is tried, then the current one. `done` once the account
 * answers with the new email; with both addresses required, the first code leaves the other one due.
 */
export async function confirmEmailChange(
  code: string,
  addresses: { next: string; current: string },
  client: Client = supabase,
): Promise<{ ok: true; done: boolean } | { ok: false; error: AuthErrorKey }> {
  for (const email of [addresses.next, addresses.current]) {
    const { data, error } = await client.auth.verifyOtp({ email, token: code, type: 'email_change' });
    // A first of two confirmations answers a message, not a user (or the user still on the old email).
    if (error === null) return { ok: true, done: data.user?.email?.toLowerCase() === addresses.next.toLowerCase() };
    const key = toAuthErrorKey(error);
    if (key !== 'auth.error.invalidCode') return { ok: false, error: key };
  }
  return { ok: false, error: 'auth.error.invalidCode' };
}
