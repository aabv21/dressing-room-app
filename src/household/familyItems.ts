// The Family view's grid cells: a member's shared piece, whose it is, and who has it when it's lent.
import type { GridItem } from '../closet/ClosetGrid';
import type { MessageKey } from '../i18n';
import { nameOf, type Household } from './householdModel';
import type { FamilyGarment } from './householdRepository';

type Translate = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

/** "With you", "With Bea", or the status, for a piece that isn't available. */
export function familyBadge(g: Pick<FamilyGarment, 'status' | 'lent_to'>, household: Household | null, me: string | null, t: Translate): string | undefined {
  if (g.status === 'available') return undefined;
  if (g.status === 'lent' && g.lent_to !== null) {
    if (g.lent_to === me) return t('family.withYou');
    const name = nameOf(household, g.lent_to);
    if (name !== null) return t('family.lentTo', { name });
  }
  return t(`garment.status.${g.status}`);
}

export function familyGridItems(
  garments: readonly FamilyGarment[],
  thumbUrls: ReadonlyMap<string, string>,
  household: Household | null,
  me: string | null,
  t: Translate,
): GridItem[] {
  return garments.map((g) => {
    const owner = nameOf(household, g.user_id);
    const badge = familyBadge(g, household, me, t);
    return {
      id: g.id,
      thumbUri: thumbUrls.get(g.id) ?? '',
      cacheKey: `${g.id}:thumb:${String(g.photo_version)}`,
      wearCount: 0,
      label: g.category === null ? t('garment.unnamed') : t(`garment.category.${g.category}`),
      ...(owner === null ? {} : { caption: t('family.owner', { name: owner }) }),
      ...(badge === undefined ? {} : { badge }),
    };
  });
}
