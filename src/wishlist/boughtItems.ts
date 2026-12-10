// Items already sent to the closet whose removal failed, in kv `wishlistBought.<userId>`: reopening the
// wishlist offers only Remove for them, so a piece is never added twice.
import { kvGetJson, kvRemove, kvSet } from '../lib/kv';

const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === 'string');

const keyOf = (userId: string): string => `wishlistBought.${userId}`;

export function boughtItems(userId: string): ReadonlySet<string> {
  return new Set(kvGetJson(keyOf(userId), isIds) ?? []);
}

export function setBought(userId: string, id: string, bought: boolean): void {
  const ids = [...boughtItems(userId)].filter((other) => other !== id);
  if (bought) ids.push(id);
  if (ids.length === 0) kvRemove(keyOf(userId));
  else kvSet(keyOf(userId), JSON.stringify(ids));
}
