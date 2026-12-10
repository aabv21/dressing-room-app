// The duplicate rule (docs/ai.md#should-i-buy-it): `buy-check`'s, and, with `strict`, the app's Review note.
// Pure and import-free at runtime.

import type { GarmentAttributes } from './extraction.ts';
import type { RuleGarment } from './outfitRules.ts';

export const MAX_DUPLICATES = 3;

/** Read only by the strict rule; the functions' closet rows carry no material. */
type Make = Partial<Pick<GarmentAttributes, 'material' | 'fit'>>;

/** The piece judged: only the fields the rule reads. */
export type DuplicateProbe = Pick<GarmentAttributes, 'category' | 'colors' | 'pattern'> & { formality: number | null } & Make;

/** A closet piece it's compared with: the app's rows and the functions' `RuleGarment` both fit. */
export type DuplicateCandidate = Pick<RuleGarment, 'id' | 'category' | 'colors' | 'pattern' | 'formality' | 'status'> & Make;

const known = <T>(a: T | null, b: T | null): boolean => a !== null && b !== null;

/** A value missing on either side rules nothing out. */
const agree = <T>(a: T | null = null, b: T | null = null): boolean => !known(a, b) || a === b;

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
 * `strict` also needs the same material and fit: a second plain black T-shirt is common in a closet.
 */
export function findDuplicates(
  item: DuplicateProbe,
  garments: readonly DuplicateCandidate[],
  { strict = false }: { strict?: boolean } = {},
): string[] {
  const primary = item.colors[0];
  if (item.category === null || primary === undefined) return [];
  return garments
    .filter((g) => {
      if (g.status === 'donated' || g.category !== item.category) return false;
      const own = g.colors[0];
      const overlaps = g.colors.includes(primary) || (own !== undefined && item.colors.includes(own));
      return overlaps && agree(item.pattern, g.pattern) && (!strict || (agree(item.material, g.material) && agree(item.fit, g.fit)));
    })
    .map((g) => ({ id: g.id, distance: distance(item, g) }))
    .sort((a, b) => compareDistance(a.distance, b.distance) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, MAX_DUPLICATES)
    .map(({ id }) => id);
}
