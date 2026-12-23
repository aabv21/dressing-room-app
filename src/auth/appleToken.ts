// The fire-and-forget hand-off of a Sign in with Apple credential to `apple-token`, which keeps the refresh
// token account deletion revokes (docs/app.md#auth-srcauth).
import type { Client } from './emailAuth';

/** The `apple-token` function's outcome words (`supabase/functions/apple-token/handler.ts`). */
const APPLE_TOKEN_OUTCOME = /^[a-z_]{1,32}$/;

function logAppleTokenOutcome(outcome: string): void {
  if (__DEV__) {
    console.info(`apple-token: ${outcome}`);
  }
}

/**
 * iOS sends the one-time `code`, Android's web sign-in Apple's `refreshToken`. Never awaited and never
 * failing the sign-in; only the outcome word is logged (dev), never the code or the token.
 */
export function sendToAppleToken(client: Client, body: { code: string } | { refreshToken: string }): void {
  try {
    client.functions
      .invoke<{ outcome?: unknown }>('apple-token', { body })
      .then(
        ({ data, error }) => {
          const outcome = error === null && typeof data?.outcome === 'string' ? data.outcome : 'failed';
          logAppleTokenOutcome(APPLE_TOKEN_OUTCOME.test(outcome) ? outcome : 'failed');
        },
        () => {
          logAppleTokenOutcome('failed');
        },
      )
      // A throw inside the logging itself must not surface as an unhandled rejection.
      .catch(() => undefined);
  } catch {
    logAppleTokenOutcome('failed');
  }
}
