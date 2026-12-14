// Hands the palette's selfie request to the selfie screen and its suggestions back, in memory: no route
// param, so a deep link can't open the camera for nothing (docs/app.md#the-color-palette-srcpalette).
import { router } from 'expo-router';

import type { QuizAnswers } from './quiz';

/** One trip to the selfie screen; compared by identity. */
export type SelfieRequest = { readonly openedAt: number };

export type SelfieResult = Partial<QuizAnswers>;

let held: { request: SelfieRequest; resolve: (result: SelfieResult | null) => void } | null = null;

/**
 * Opens the selfie screen; resolves the suggested answers, or null once it's left without them. While
 * another request is held (a double tap) it opens nothing and resolves null at once: one camera at a time.
 */
export function openSelfie(): Promise<SelfieResult | null> {
  if (held !== null) return Promise.resolve(null);
  return new Promise((resolve) => {
    held = { request: { openedAt: Date.now() }, resolve };
    router.push('/selfie');
  });
}

export function currentSelfieRequest(): SelfieRequest | null {
  return held?.request ?? null;
}

/** Resolves `request` with `result` if it's still the one held; a later call changes nothing. */
export function finishSelfie(request: SelfieRequest, result: SelfieResult | null): void {
  if (held?.request !== request) return;
  const { resolve } = held;
  held = null;
  resolve(result);
}
