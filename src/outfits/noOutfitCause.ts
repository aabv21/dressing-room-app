// Why Today has no outfit, read from the closet with lucky-list's own slot rules (`outfitRules.ts`):
// the first cause that applies, in the order docs/app.md#outfits-srcoutfits gives.
import { slotOf, type Slot } from '../closet/catalog';
import { isActive, isSuggestable } from '../closet/closetSelectors';
import type { Garment } from '../closet/garmentRepository';
import { isCompleteOutfit } from '../../supabase/functions/_shared/outfitRules.ts';

export type NoOutfitCause =
  | { kind: 'no_shoes' }
  | { kind: 'shoes_unavailable' }
  | { kind: 'no_base'; missing: readonly ('top' | 'bottom')[] }
  | { kind: 'base_unavailable'; slot: 'top' | 'bottom' | 'one_piece' }
  | { kind: 'all_excluded' };

/** The slots of the active, categorized garments that pass `keep`. */
function slotsOf(garments: readonly Garment[], keep: (g: Garment) => boolean): Set<Slot> {
  return new Set(garments.flatMap((g) => (isActive(g) && g.category !== null && keep(g) ? [slotOf(g.category)] : [])));
}

/**
 * Null when the closet could make an outfit: then the day's rules (occasion, season, weather) or
 * "Not for me" combinations emptied the list, which the closet alone can't tell.
 */
export function noOutfitCause(garments: readonly Garment[]): NoOutfitCause | null {
  const owned = slotsOf(garments, () => true);
  const available = slotsOf(garments, (g) => g.status === 'available');
  // What lucky-list draws from: available and in suggestions.
  const usable = slotsOf(garments, (g) => g.status === 'available' && isSuggestable(g));

  if (!owned.has('shoes')) return { kind: 'no_shoes' };
  if (!usable.has('shoes')) return { kind: 'shoes_unavailable' };
  // Shoes are usable from here on, so a complete outfit means a top-and-bottom pair or a dress.
  if (!isCompleteOutfit([...owned])) {
    const missing = (['top', 'bottom'] as const).filter((slot) => !owned.has(slot));
    return { kind: 'no_base', missing };
  }
  if (!isCompleteOutfit([...available])) {
    // The view that can fix it: the short half of a pair the closet owns, else its dresses.
    const pair = owned.has('top') && owned.has('bottom');
    return { kind: 'base_unavailable', slot: !pair ? 'one_piece' : available.has('top') ? 'bottom' : 'top' };
  }
  if (!isCompleteOutfit([...usable])) return { kind: 'all_excluded' };
  return null;
}
