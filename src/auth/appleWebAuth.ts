// Sign in with Apple on Android: Auth's Apple page in a browser tab, back through a PKCE code
// (docs/app.md#sign-in-with-apple-on-android).
import * as WebBrowser from 'expo-web-browser';

import { supabase } from '../lib/supabase';
import { sendToAppleToken } from './appleToken';
import { toAuthErrorKey } from './errors';
import type { AuthErrorKey } from './errors';
import type { Client, Result } from './emailAuth';

/** Where Auth sends the browser back; Android also hands it to the router (`src/app/auth/apple.tsx`). */
export const APPLE_WEB_REDIRECT = 'dressingroom://auth/apple';

/** `expo-web-browser`'s `openAuthSessionAsync`, narrowed to what this flow reads. */
export type OpenAuthSession = (url: string, redirectUrl: string) => Promise<{ type: string; url?: string }>;

let inFlight = false;

/** True while a sign-in started here hasn't settled, so the deep-link route leaves its code alone. */
export function appleWebSignInInFlight(): boolean {
  return inFlight;
}

/** The one-time code Auth put in the redirect; null when the query or fragment names an error, or there's no code. */
export function codeFromRedirect(url: string): string | null {
  try {
    const parsed = new URL(url);
    const fragment = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    if (parsed.searchParams.has('error') || fragment.has('error')) return null;
    const code = parsed.searchParams.get('code');
    return code === null || code === '' ? null : code;
  } catch {
    return null;
  }
}

/** A failure the user can do nothing specific about reads as Apple not finishing; offline and rate limits keep their copy. */
const asAppleFailure = (key: AuthErrorKey): AuthErrorKey => (key === 'auth.error.unknown' ? 'auth.error.appleIncomplete' : key);

/** Exchanges the code for the session, then hands Apple's refresh token to `apple-token` (never awaited). */
async function finish(client: Client, code: string, flowId: string | null): Promise<Result> {
  const { data, error } = await client.auth.exchangeCodeForSession(code, flowId === null ? undefined : { flowId });
  if (error !== null) return { ok: false, error: asAppleFailure(toAuthErrorKey(error)) };
  const refreshToken = data.session.provider_refresh_token;
  if (typeof refreshToken === 'string' && refreshToken !== '') sendToAppleToken(client, { refreshToken });
  return { ok: true };
}

/** A closed tab is a cancel, like a dismissed Apple or Google sheet; an error or a missing code is `appleIncomplete`. */
export async function signInWithAppleWeb(
  client: Client = supabase,
  openAuthSession: OpenAuthSession = WebBrowser.openAuthSessionAsync,
): Promise<Result> {
  inFlight = true;
  try {
    const { data, error } = await client.auth.signInWithOAuth({
      provider: 'apple',
      options: { redirectTo: APPLE_WEB_REDIRECT, skipBrowserRedirect: true },
    });
    if (error !== null) return { ok: false, error: toAuthErrorKey(error) };
    const session = await openAuthSession(data.url, APPLE_WEB_REDIRECT);
    if (session.type === 'cancel' || session.type === 'dismiss') return { ok: false, error: 'auth.error.cancelled' };
    const code = session.type === 'success' && session.url !== undefined ? codeFromRedirect(session.url) : null;
    if (code === null) return { ok: false, error: 'auth.error.appleIncomplete' };
    return await finish(client, code, data.flowId ?? null);
  } catch (error) {
    return { ok: false, error: toAuthErrorKey(error) };
  } finally {
    inFlight = false;
  }
}

/**
 * A code the router received with no sign-in in flight: Android restarted the app while the tab was open.
 * The flow id is gone with the old process, so auth-js uses the newest stored verifier.
 */
export async function resumeAppleWebSignIn(code: string, client: Client = supabase): Promise<Result> {
  try {
    return await finish(client, code, null);
  } catch (error) {
    return { ok: false, error: toAuthErrorKey(error) };
  }
}
