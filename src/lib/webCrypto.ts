// React Native's engine has no WebCrypto, and without it auth-js sends a PKCE verifier as its own `plain`
// challenge and draws it from Math.random (docs/red-team.md#sign-in-with-apple-on-android).
import { digest, getRandomValues } from 'expo-crypto';

/**
 * Gives the engine the two WebCrypto calls auth-js's PKCE asks for; an engine with its own keeps it.
 * NOTE: `subtle` has `digest` only (it takes the algorithm's name, as expo-crypto does), so auth-js's
 * `getClaims` would fail on `importKey`; give it a full polyfill if the app ever verifies a token itself.
 */
export function installWebCrypto(): void {
  const engine = globalThis as { crypto?: { subtle?: unknown } };
  if (engine.crypto?.subtle !== undefined) return;
  Object.defineProperty(globalThis, 'crypto', { value: { getRandomValues, subtle: { digest } }, configurable: true, writable: true });
}
