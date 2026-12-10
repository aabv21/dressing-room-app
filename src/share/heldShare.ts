// The share taken from the module, held in memory until its screen takes it. Never in a route param:
// a deep link could otherwise point the add flow at any file or start a read (docs/app.md#the-share-sheet-srcshare).
import { deletePhoto } from '../closet/upload/preparePhoto';
import type { IncomingShare } from './incomingShare';

let held: IncomingShare | null = null;

/** A newer share replaces one still held; a replaced image's cache copy is deleted. */
export function holdShare(share: IncomingShare): void {
  if (held?.kind === 'image' && (share.kind !== 'image' || share.uri !== held.uri)) deletePhoto(held.uri);
  held = share;
}

export function heldShareKind(): IncomingShare['kind'] | null {
  return held?.kind ?? null;
}

/** The held text, once. */
export function takeHeldText(): string | null {
  if (held?.kind !== 'text') return null;
  const { text } = held;
  held = null;
  return text;
}

/** The held image's cache copy, once; the caller deletes it. */
export function takeHeldImage(): string | null {
  if (held?.kind !== 'image') return null;
  const { uri } = held;
  held = null;
  return uri;
}
