// Review's duplicate note (docs/app.md#the-closet-srccloset): `buy-check`'s rule, strict, on the closet already loaded.
import { findDuplicates } from '../../supabase/functions/_shared/duplicates.ts';
import type { Garment } from './garmentRepository';

/** Ties (one batch's uploads) go by id, so of two photos of one piece exactly one is the later. */
function addedBefore(a: Garment, b: Garment): boolean {
  const difference = Date.parse(a.created_at) - Date.parse(b.created_at);
  return difference < 0 || (difference === 0 && a.id < b.id);
}

/**
 * Confirmed before `garment` was read (an unreviewed row's `updated_at`), so its own card couldn't name
 * `garment`. Confirmed later, it did, and a second note would ask about the same pair again.
 */
function confirmedBeforeRead(other: Garment, garment: Garment): boolean {
  return other.reviewed_at !== null && Date.parse(other.reviewed_at) <= Date.parse(garment.updated_at);
}

/** The closest piece already there that `garment` likely repeats; null until its attributes are read. */
export function duplicateOf(garment: Garment, garments: readonly Garment[]): Garment | null {
  if (garment.extraction_status !== 'done') return null;
  const owned = garments.filter((other) => other.id !== garment.id && (addedBefore(other, garment) || confirmedBeforeRead(other, garment)));
  const [closest] = findDuplicates(garment, owned, { strict: true });
  return owned.find(({ id }) => id === closest) ?? null;
}
