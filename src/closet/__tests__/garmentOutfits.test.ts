import type { SavedOutfit } from '../../outfits/savedOutfits';
import type { PlannedOutfit } from '../../planner/plannedOutfits';
import { garmentOutfits, lastWornParts, OUTFITS_SHOWN } from '../garmentOutfits';

const G = 'g-1';
const plan = (day: string, garmentIds: string[] = [G, 'g-2']): PlannedOutfit => ({ id: `p-${day}`, day, garmentIds, occasion: null });
const saved = (id: string, savedAt: string, garmentIds: string[] = [G, 'g-3']): SavedOutfit => ({ id, savedAt, score: null, garmentIds, name: null, occasion: null });

describe('lastWornParts', () => {
  test.each([
    ['today', '2026-12-10T00:00:00+00:00', 0],
    ['yesterday', '2026-12-09T00:00:00+00:00', 1],
    ['three days ago', '2026-12-07T00:00:00+00:00', 3],
  ])('%s', (_, lastWornAt, days) => {
    expect(lastWornParts(lastWornAt, '2026-12-10')).toEqual({ days, day: lastWornAt.slice(0, 10) });
  });

  test('never worn is null', () => {
    expect(lastWornParts(null, '2026-12-10')).toBeNull();
  });

  test('reads the stored calendar day whatever the time zone (last_worn_at is that day at UTC midnight)', () => {
    expect(lastWornParts('2026-12-07T00:00:00.000Z', '2026-12-10')?.day).toBe('2026-12-07');
  });
});

describe('garmentOutfits', () => {
  test('planned days from today on come first, soonest first, then saved outfits, newest first', () => {
    const outfits = garmentOutfits(
      G,
      [plan('2026-12-14'), plan('2026-12-09'), plan('2026-12-10'), plan('2026-12-12', ['g-5', 'g-6'])],
      [saved('s-old', '2026-10-01T10:00:00Z'), saved('s-new', '2026-12-01T10:00:00Z'), saved('s-other', '2026-12-05T10:00:00Z', ['g-7', 'g-8'])],
      '2026-12-10',
    );

    expect(outfits).toEqual([
      { kind: 'planned', day: '2026-12-10' },
      { kind: 'planned', day: '2026-12-14' },
      { kind: 'saved', id: 's-new', savedAt: '2026-12-01T10:00:00Z' },
      { kind: 'saved', id: 's-old', savedAt: '2026-10-01T10:00:00Z' },
    ]);
  });

  test(`shows at most ${String(OUTFITS_SHOWN)}`, () => {
    const many = Array.from({ length: 9 }, (_, n) => saved(`s-${String(n)}`, `2026-11-${String(10 + n)}T10:00:00Z`));

    const outfits = garmentOutfits(G, [plan('2026-12-11')], many, '2026-12-10');

    expect(OUTFITS_SHOWN).toBe(6);
    expect(outfits).toHaveLength(6);
    expect(outfits[0]).toEqual({ kind: 'planned', day: '2026-12-11' });
    expect(outfits[1]).toEqual({ kind: 'saved', id: 's-8', savedAt: '2026-11-18T10:00:00Z' });
  });

  test('none when the piece is in nothing saved or planned (or the lists are still loading)', () => {
    expect(garmentOutfits(G, [plan('2026-12-11', ['g-9', 'g-10'])], null, '2026-12-10')).toEqual([]);
  });
});
