// The Items view's actions on a selection: one write for every garment (statuses, suggestions) or
// the shared delete path, the closet's copy patched at once, and Donate's Undo.
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { useUndoWindowMs } from '../outfits/useWearLog';
import { useCloset } from './ClosetProvider';
import { donatedLocally } from './closetSelectors';
import { deleteGarments, updateGarments, type BulkResult, type Garment, type GarmentPatch } from './garmentRepository';

export type BulkAction = 'laundry' | 'available' | 'lent' | 'donate' | 'exclude' | 'include' | 'share' | 'private' | 'delete';

type GarmentStatus = Garment['status'];

function patchFor(action: Exclude<BulkAction, 'delete'>): GarmentPatch {
  switch (action) {
    case 'laundry':
      return { status: 'laundry' };
    case 'available':
      return { status: 'available' };
    case 'lent':
      return { status: 'lent' };
    case 'donate':
      return { status: 'donated' };
    case 'exclude':
      return { suggest: false };
    case 'include':
      return { suggest: true };
    case 'share':
      return { visibility: 'household' };
    case 'private':
      return { visibility: 'private' };
  }
}

/** What Donate's Undo puts back: each donated garment's status before. */
export type DonatedUndo = { previous: ReadonlyMap<string, GarmentStatus> };

export function useBulkActions(): {
  run: (action: BulkAction, ids: readonly string[]) => Promise<BulkResult>;
  busy: boolean;
  donated: DonatedUndo | null;
  undoDonate: () => Promise<BulkResult | null>;
} {
  const { userId } = useAuth();
  const { garments, patchLocal, removeManyLocal, refresh } = useCloset();
  const garmentsRef = useRef(garments);
  useEffect(() => {
    garmentsRef.current = garments;
  }, [garments]);
  const [busy, setBusy] = useState(false);
  const [donated, setDonated] = useState<DonatedUndo | null>(null);
  const undoWindow = useUndoWindowMs();
  useEffect(() => {
    if (donated === null) return undefined;
    const timer = setTimeout(() => {
      setDonated(null);
    }, undoWindow);
    return () => {
      clearTimeout(timer);
    };
  }, [donated, undoWindow]);

  const run = useCallback(
    async (action: BulkAction, ids: readonly string[]): Promise<BulkResult> => {
      setBusy(true);
      if (action === 'delete') {
        const result =
          userId === null ? { done: [], failed: [...ids], error: 'unknown' as const } : await deleteGarments(userId, ids);
        if (result.done.length > 0) removeManyLocal(result.done);
        setBusy(false);
        return result;
      }
      const before = new Map(garmentsRef.current.map((g) => [g.id, g.status]));
      const patch = patchFor(action);
      const result = await updateGarments(ids, patch);
      if (result.done.length > 0) {
        patchLocal(result.done, action === 'donate' ? donatedLocally() : patch);
        // The server resets a washed garment's count; the next read brings it.
        if (patch.status !== undefined) void refresh();
      }
      if (action === 'donate' && result.done.length > 0) {
        setDonated({ previous: new Map(result.done.map((id) => [id, before.get(id) ?? 'available'])) });
      }
      setBusy(false);
      return result;
    },
    [userId, patchLocal, removeManyLocal, refresh],
  );

  const undoDonate = useCallback(async (): Promise<BulkResult | null> => {
    const target = donated;
    if (target === null) return null;
    setDonated(null);
    setBusy(true);
    const byStatus = new Map<GarmentStatus, string[]>();
    for (const [id, status] of target.previous) byStatus.set(status, [...(byStatus.get(status) ?? []), id]);
    const total: BulkResult = { done: [], failed: [], error: null };
    for (const [status, ids] of byStatus) {
      const result = await updateGarments(ids, { status });
      if (result.done.length > 0) patchLocal(result.done, { status });
      total.done.push(...result.done);
      total.failed.push(...result.failed);
      total.error ??= result.error;
    }
    void refresh();
    // A fresh object restarts the window, so the retry keeps each garment's own status.
    if (total.failed.length > 0) {
      const failed = new Set(total.failed);
      setDonated({ previous: new Map([...target.previous].filter(([id]) => failed.has(id))) });
    }
    setBusy(false);
    return total;
  }, [donated, patchLocal, refresh]);

  return { run, busy, donated, undoDonate };
}
