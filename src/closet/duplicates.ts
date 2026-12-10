// Review's duplicate note (docs/app.md#the-closet-srccloset): `buy-check`'s own rule, run on the closet already loaded.
import { findDuplicates } from '../../supabase/functions/_shared/duplicates.ts';
import type { Garment } from './garmentRepository';

/** Ties (one batch's uploads) go by id, so of two photos of one piece exactly one is the later. */
function addedBefore(a: Garment, b: Garment): boolean {
  const difference = Date.parse(a.created_at) - Date.parse(b.created_at);
  return difference < 0 || (difference === 0 && a.id < b.id);
}

/** The closest piece added before `garment` that it likely repeats; null until its attributes are read. */
export function duplicateOf(garment: Garment, garments: readonly Garment[]): Garment | null {
  if (garment.extraction_status !== 'done') return null;
  const earlier = garments.filter((other) => addedBefore(other, garment));
  const [closest] = findDuplicates(garment, earlier);
  return earlier.find(({ id }) => id === closest) ?? null;
}
