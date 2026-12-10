// For you's "already owned" rule, shared by the function and the app; type imports only, so the app
// never bundles the server's prompts with it.
import type { Archetype } from './archetypes.ts';
import type { RuleGarment } from './outfitRules.ts';

/** True when the user already has the archetype: a garment that isn't donated, of the same category and first color. */
export function ownsArchetype(
  garments: readonly Pick<RuleGarment, 'status' | 'category' | 'colors'>[],
  archetype: Pick<Archetype, 'category' | 'colors'>,
): boolean {
  return garments.some(
    (item) => item.status !== 'donated' && item.category === archetype.category && item.colors[0] === archetype.colors[0],
  );
}
