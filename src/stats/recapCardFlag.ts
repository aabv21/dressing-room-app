// The last month (`YYYY-MM`) whose recap was seen or turned down, per account in kv `recapCard.<userId>`:
// Today offers each month once (docs/app.md#the-recap).
import { useSyncExternalStore } from 'react';

import { kvGet, kvSet } from '../lib/kv';

export function recapCardKey(userId: string): string {
  return `recapCard.${userId}`;
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function markRecapSeen(userId: string, month: string): void {
  if (kvGet(recapCardKey(userId)) === month) return;
  kvSet(recapCardKey(userId), month);
  for (const listener of listeners) listener();
}

export function useRecapSeen(userId: string): string | null {
  return useSyncExternalStore(subscribe, () => kvGet(recapCardKey(userId)));
}
