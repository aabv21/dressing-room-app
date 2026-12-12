// What became of a sign-in the Apple redirect route finished on its own, handed to the next Welcome in memory
// (docs/app.md#sign-in-with-apple-on-android).
import type { AuthErrorKey } from './errors';

let pending: AuthErrorKey | null = null;

export function handOffAppleWebError(error: AuthErrorKey): void {
  pending = error;
}

/** The handed-off error, once: reading it clears it, so a later Welcome doesn't repeat it. */
export function takeAppleWebError(): AuthErrorKey | null {
  const error = pending;
  pending = null;
  return error;
}
