// The duplicate rule (docs/ai.md#should-i-buy-it): shared by `buy-check` and the app's Review note, so a
// checked item and a new upload are judged the same way. Pure and import-free at runtime.

import type { GarmentAttributes } from './extraction.ts';
import type { RuleGarment } from './outfitRules.ts';

export const MAX_DUPLICATES = 3;

/** The piece judged: only the fields the rule reads. */
export type DuplicateProbe = Pick<GarmentAttributes, 'category' | 'colors' | 'pattern'> & { formality: number | null };

/** A closet piece it's compared with: the app's rows and the functions' `RuleGarment` both fit. */
export type DuplicateCandidate = Pick<RuleGarment, 'id' | 'category' | 'colors' | 'pattern' | 'formality' | 'status'>;

const known = <T>(a: T | null, b: T | null): boolean => a !== null && b !== null;

/** How far a duplicate sits from the item: smaller is closer, compared field by field. */
function distance(item: DuplicateProbe, garment: DuplicateCandidate): number[] {
  const formalityGap = item.formality !== null && garment.formality !== null ? Math.abs(item.formality - garment.formality) : 5;
  const shared = garment.colors.filter((color) => item.colors.includes(color)).length;
  return [
    garment.colors[0] === item.colors[0] ? 0 : 1,
    known(item.pattern, garment.pattern) && item.pattern === garment.pattern ? 0 : 1,
    formalityGap,
    -shared,
  ];
}

function compareDistance(a: readonly number[], b: readonly number[]): number {
  for (const [index, value] of a.entries()) {
    const difference = value - (b.at(index) ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * Garments not donated of the same category whose primary color overlaps the item's (either primary
 * among the other's colors) and whose pattern matches when both are known; closest first, at most 3.
 */
export function findDuplicates(item: DuplicateProbe, garments: readonly DuplicateCandidate[]): string[] {
  const primary = item.colors[0];
  if (item.category === null || primary === undefined) return [];
  return garments
    .filter((g) => {
      if (g.status === 'donated' || g.category !== item.category) return false;
      const own = g.colors[0];
      const overlaps = g.colors.includes(primary) || (own !== undefined && item.colors.includes(own));
      return overlaps && (!known(item.pattern, g.pattern) || item.pattern === g.pattern);
    })
    .map((g) => ({ id: g.id, distance: distance(item, g) }))
    .sort((a, b) => compareDistance(a.distance, b.distance) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, MAX_DUPLICATES)
    .map(({ id }) => id);
}
