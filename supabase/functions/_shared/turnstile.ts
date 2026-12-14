// Cloudflare Turnstile's server-side check of a token the poll page's widget solved (docs/api.md#poll-public).

import { fetchWithDeadline } from './http.ts';
import { isRecord } from './guards.ts';

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Cloudflare's own ceiling on a token's length. */
const TOKEN_MAX = 2048;
const VERIFY_TIMEOUT_MS = 5_000;

/** True only when Cloudflare says the token is good and was solved for `action`; never throws. */
export async function verifyTurnstile(fetchFn: typeof fetch, secret: string, token: string, action: string): Promise<boolean> {
  if (token === '' || token.length > TOKEN_MAX) return false;
  try {
    const response = await fetchWithDeadline(
      fetchFn,
      TURNSTILE_VERIFY_URL,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ secret, response: token }).toString(),
      },
      VERIFY_TIMEOUT_MS,
    );
    if (!response.ok) return false;
    const body: unknown = await response.json();
    return isRecord(body) && body.success === true && body.action === action;
  } catch {
    return false;
  }
}
