// The Saved list's rules that need no request: the read's cap, names, and the occasion filter.
import { OCCASIONS, type Occasion } from '../closet/catalog';
import type { SavedOutfit } from './savedOutfits';

// NOTE: past 200 saved outfits the oldest don't list (Saved says so); upgrade path: page by `saved_at` with a server-side occasion filter once someone keeps that many.
/** The most saved outfits one read lists, newest first. */
export const SAVED_LIMIT = 200;

/** `outfits_name_check`'s limit. */
export const SAVED_NAME_MAX = 40;

/** What the user typed as a name, trimmed; null when blank. */
export function outfitName(raw: string): string | null {
  const name = raw.trim();
  return name === '' ? null : name;
}

/** The occasions the list has, in the catalog's order: the filter offers only these. */
export function savedOccasions(saved: readonly SavedOutfit[]): Occasion[] {
  return OCCASIONS.filter((occasion) => saved.some((outfit) => outfit.occasion === occasion));
}

/** The outfits saved for `occasion`; all of them for null. */
export function filterSaved(saved: readonly SavedOutfit[], occasion: Occasion | null): readonly SavedOutfit[] {
  return occasion === null ? saved : saved.filter((outfit) => outfit.occasion === occasion);
}
