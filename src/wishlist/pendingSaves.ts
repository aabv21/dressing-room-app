// Saves whose end isn't known, in kv `wishlistPending.<userId>`: offline (or with the app killed) between the
// photos and the row, nothing else remembers those photos (docs/app.md#wishlist-srcwishlist).
import { setStoredId, storedIds } from './storedIds';
import { saveWishlistItem, settleWishlistPhotos, type SaveResult, type WishlistInput } from './wishlistRepository';

const keyOf = (userId: string): string => `wishlistPending.${userId}`;

// One at a time: a sweep during a save would find no row yet and take away the photos being saved.
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = turn.then(work, work);
  turn = next.catch(() => undefined);
  return next;
}

async function sweep(userId: string): Promise<void> {
  for (const id of storedIds(keyOf(userId))) {
    // Not now (offline): the record waits for the next save or visit, and so do the others.
    if (!(await settleWishlistPhotos(userId, id).catch(() => false))) return;
    setStoredId(keyOf(userId), id, false);
  }
}

/** Settles what earlier saves left unknown; never throws. */
export function sweepPendingSaves(userId: string): Promise<void> {
  return inTurn(() => sweep(userId));
}

export async function saveToWishlist(
  userId: string,
  id: string,
  input: WishlistInput,
  files: { fullUri: string; thumbUri: string },
): Promise<SaveResult> {
  const result = await inTurn(async () => {
    setStoredId(keyOf(userId), id, true);
    const saved = await saveWishlistItem(userId, id, input, files);
    if (saved.ok || saved.settled) setStoredId(keyOf(userId), id, false);
    return saved;
  });
  // In its own turn, so earlier items' cleanup never keeps the user waiting.
  if (result.ok) void sweepPendingSaves(userId);
  return result;
}
