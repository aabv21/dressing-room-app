// Hands a photo to the editor route and its result back, in memory: never a route param, so a deep link
// can't point the editor at a file (docs/app.md#the-photo-editor-srcclosetphotoedit).
import { router } from 'expo-router';

import type { EditSource } from './renderEdit';

/** `offerCutOut`: show "Remove the background again" (a stored photo, already cut out once). */
export type EditRequest = { source: EditSource; offerCutOut: boolean };

/** The photo to use (the source itself when nothing changed) and whether the queue cuts it out. */
export type EditResult = { uri: string; cutOut: boolean };

let held: { request: EditRequest; resolve: (result: EditResult | null) => void } | null = null;

/**
 * Opens the editor on `request`; resolves its result, or null once it's left without Done. While another
 * request is held (a double tap) it opens nothing and resolves null at once: one editor at a time.
 */
export function openPhotoEditor(request: EditRequest): Promise<EditResult | null> {
  if (held !== null) return Promise.resolve(null);
  return new Promise((resolve) => {
    held = { request, resolve };
    router.push('/photo-edit');
  });
}

export function currentEditRequest(): EditRequest | null {
  return held?.request ?? null;
}

/** Resolves `request` with `result` if it's still the one held; a later call changes nothing. */
export function finishEdit(request: EditRequest, result: EditResult | null): void {
  if (held?.request !== request) return;
  const { resolve } = held;
  held = null;
  resolve(result);
}
