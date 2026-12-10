// "Should I buy it?": a photographed item against the closet (docs/ai.md#should-i-buy-it). Pure, so the
// verdict comes from these rules and two numbers, never from the model.

import { findDuplicates } from './duplicates.ts';
import type { GarmentAttributes } from './extraction.ts';
import { pieceGain, wardrobeOf } from './forYou.ts';
import type { RuleGarment } from './outfitRules.ts';

/** With a duplicate, at most this many new outfits is a `skip`. */
export const LOW_NEW_OUTFITS = 5;
/** With no duplicate, at least this many new outfits is a `buy`. */
export const HIGH_NEW_OUTFITS = 10;

export type Verdict = 'buy' | 'think' | 'skip';

export type Comparison = { duplicates: { id: string }[]; newOutfits: number; verdict: Verdict };

/** The item as a garment the user doesn't own yet, so the outfit rules can judge it. */
export function candidateGarment(item: GarmentAttributes): RuleGarment {
  return {
    id: 'candidate',
    category: item.category,
    colors: [...item.colors],
    pattern: item.pattern,
    formality: item.formality,
    seasons: [...item.seasons],
    warmth: item.warmth,
    fit: item.fit,
    status: 'available',
    last_worn_at: null,
    wear_count: 0,
    suggest: true,
    updated_at: '1970-01-01T00:00:00Z',
    pinned_on: null,
  };
}

export function buyVerdict(duplicates: number, newOutfits: number): Verdict {
  if (duplicates > 0 && newOutfits <= LOW_NEW_OUTFITS) return 'skip';
  if (duplicates === 0 && newOutfits >= HIGH_NEW_OUTFITS) return 'buy';
  return 'think';
}

/** New outfits count For you's way (the wardrobe, suggestable pieces) with no season: a purchase is for the year. */
export function compareWithCloset(item: GarmentAttributes, garments: readonly RuleGarment[]): Comparison {
  const duplicates = findDuplicates(item, garments).map((id) => ({ id }));
  const suggestable = wardrobeOf(garments).filter((g) => g.suggest);
  const { newOutfits } = pieceGain(candidateGarment(item), suggestable, { season: null });
  return { duplicates, newOutfits, verdict: buyVerdict(duplicates.length, newOutfits) };
}
