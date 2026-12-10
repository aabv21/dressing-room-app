// The garment detail's "Last worn" and "Outfits it's in", from what the app already holds: the
// garment row, the stored plans and the Saved list.
import type { SavedOutfit } from '../outfits/savedOutfits';
import type { PlannedOutfit } from '../planner/plannedOutfits';
import { daysBetween } from '../stats/periods';

/** The most outfits the detail lists. */
export const OUTFITS_SHOWN = 6;

/** How long ago and which calendar day; null when never worn. `last_worn_at` is the worn day at UTC midnight. */
export function lastWornParts(lastWornAt: string | null, today: string): { days: number; day: string } | null {
  if (lastWornAt === null) return null;
  const day = lastWornAt.slice(0, 10);
  return { days: daysBetween(day, today), day };
}

export type GarmentOutfit = { kind: 'planned'; day: string } | { kind: 'saved'; id: string; savedAt: string };

/** The planned days still ahead (soonest first), then the saved outfits (newest first), at most `OUTFITS_SHOWN`. */
export function garmentOutfits(
  garmentId: string,
  plans: readonly PlannedOutfit[],
  saved: readonly SavedOutfit[] | null,
  today: string,
): GarmentOutfit[] {
  const planned = plans
    .filter((plan) => plan.day >= today && plan.garmentIds.includes(garmentId))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    .map((plan): GarmentOutfit => ({ kind: 'planned', day: plan.day }));
  const kept = (saved ?? [])
    .filter((outfit) => outfit.garmentIds.includes(garmentId))
    .sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0))
    .map((outfit): GarmentOutfit => ({ kind: 'saved', id: outfit.id, savedAt: outfit.savedAt }));
  return [...planned, ...kept].slice(0, OUTFITS_SHOWN);
}
