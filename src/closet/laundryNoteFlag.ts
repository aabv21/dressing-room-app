// The one-time note on the first automatic laundry move, per account in kv `laundryNote.<userId>`
// (`done` once answered); shown on Today and in the closet while a moved garment waits.
import { useCallback, useMemo, useSyncExternalStore } from 'react';

import { kvGet, kvSet } from '../lib/kv';
import type { Garment } from './garmentRepository';
import { autoMovedGarments } from './laundry';

export function laundryNoteKey(userId: string): string {
  return `laundryNote.${userId}`;
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLaundryNote(
  userId: string | null,
  garments: readonly Garment[],
): { pieces: Garment[]; visible: boolean; dismiss: () => void } {
  const value = useSyncExternalStore(subscribe, () => (userId === null ? 'done' : kvGet(laundryNoteKey(userId))));
  const pieces = useMemo(() => autoMovedGarments(garments), [garments]);
  const dismiss = useCallback(() => {
    if (userId === null) return;
    kvSet(laundryNoteKey(userId), 'done');
    for (const listener of listeners) listener();
  }, [userId]);
  return { pieces, visible: value !== 'done' && pieces.length > 0, dismiss };
}
