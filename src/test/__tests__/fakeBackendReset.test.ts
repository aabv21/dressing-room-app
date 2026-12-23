// No reset here on purpose: the app project's setup empties the fake before every test, so a write
// through a mock never leaks into the next test.
import { countDismissed, dismissOutfit } from '../outfitClientsMock';
import { planOutfit } from '../plannerClientsMock';

test('a test writes through the mocks', async () => {
  await dismissOutfit(['g-1', 'g-2']);
  const result = await planOutfit({ day: '2026-12-12', garmentIds: ['g-1', 'g-2'], occasion: null });

  expect(await countDismissed()).toBe(1);
  expect(result.ok && result.plan.id).toBe('plan-1');
});

test('the next test starts from an empty store', async () => {
  const result = await planOutfit({ day: '2026-12-12', garmentIds: ['g-3', 'g-4'], occasion: null });

  expect(await countDismissed()).toBe(0);
  expect(result.ok && result.plan.id).toBe('plan-1');
});
