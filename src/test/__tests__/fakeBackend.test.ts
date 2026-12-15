import type { Profile } from '../../profile/profileRepository';
import { fakeBackend } from '../fakeBackend';
import { garment } from '../garmentFixture';
import { quotaStatus } from '../quotaFixture';

// The app project's setup (jest.setupAfterEnv.ts) empties the store before each test.
const { garments, outfits, feedback, saved, wears, plans, profile, quota } = fakeBackend;

test('reset seeds the store and clears what a test wrote', async () => {
  fakeBackend.reset({ garments: [garment({ id: 'g-1' })] });
  await feedback.dismissOutfit(['g-1', 'g-2']);

  expect(await garments.listGarments('user-1')).toEqual([garment({ id: 'g-1' })]);
  expect(fakeBackend.state.dismissed.size).toBe(1);

  fakeBackend.reset();
  expect(await garments.listGarments('user-1')).toEqual([]);
  expect(fakeBackend.state.dismissed.size).toBe(0);
});

test('an empty store answers like the old mocks', async () => {
  expect(await garments.updateGarment('a', { status: 'laundry' })).toEqual({ ok: true });
  expect(await garments.updateGarments(['a', 'b'], { status: 'laundry' })).toEqual({ done: ['a', 'b'], failed: [], error: null });
  expect(await garments.deleteGarments('user-1', ['a', 'b'])).toEqual({ done: ['a', 'b'], failed: [], error: null });
  expect(await outfits.logWear({ wearId: 'w-1', garmentIds: ['a', 'b'], wornOn: '2026-12-11', occasion: null, score: null })).toEqual({
    ok: true,
  });
  expect(await outfits.saveOutfit(['a', 'b'], null, { name: null, occasion: null })).toEqual({ ok: true });
  expect(await feedback.stopSuggesting('a')).toEqual({ ok: true });
  expect(await saved.deleteSavedOutfit('nope')).toEqual({ ok: true });
  expect(await wears.deleteWear('user-1', 'nope')).toEqual({ ok: true });
  expect(await plans.removePlan('nope')).toEqual({ ok: true });
  expect(await feedback.countDismissed()).toBe(0);
  expect(await plans.planOutfit({ day: '2026-12-12', garmentIds: ['a', 'b'], occasion: null })).toEqual({
    ok: true,
    plan: { id: 'plan-1', day: '2026-12-12', garmentIds: ['a', 'b'], occasion: null },
  });
});

test('garment writes patch the stored row; deleteGarments removes it', async () => {
  fakeBackend.reset({ garments: [garment({ id: 'g-1' }), garment({ id: 'g-2' })] });

  await garments.updateGarment('g-1', { status: 'laundry' });
  await garments.updateGarments(['g-1', 'g-2'], { brand: 'Zara' });
  await garments.deleteGarments('user-1', ['g-2']);

  expect(await garments.listGarments('user-1')).toEqual([garment({ id: 'g-1', status: 'laundry', brand: 'Zara' })]);
});

test('stopSuggesting and resumeSuggesting flip suggest', async () => {
  fakeBackend.reset({ garments: [garment({ id: 'g-1' })] });

  await feedback.stopSuggesting('g-1');
  expect(fakeBackend.state.garments[0]?.suggest).toBe(false);
  await feedback.resumeSuggesting('g-1');
  expect(fakeBackend.state.garments[0]?.suggest).toBe(true);
});

test('dismiss, count, undismiss and restore work on the sorted key', async () => {
  await feedback.dismissOutfit(['g-2', 'g-1']);
  await feedback.dismissOutfit(['g-1', 'g-2']);
  await feedback.dismissOutfit(['g-3', 'g-1']);
  expect([...fakeBackend.state.dismissed]).toEqual(['g-1,g-2', 'g-1,g-3']);
  expect(await feedback.countDismissed()).toBe(2);

  await feedback.undismissOutfit(['g-2', 'g-1']);
  expect(await feedback.countDismissed()).toBe(1);
  await feedback.restoreDismissed('user-1');
  expect(await feedback.countDismissed()).toBe(0);
});

test('logWear and saveOutfit add rows; rename and delete a saved outfit', async () => {
  await outfits.logWear({ wearId: 'w-1', garmentIds: ['g-1', 'g-2'], wornOn: '2026-12-11', occasion: 'office', score: 82 });
  // log_wear is idempotent per wear id: a retry keeps one row.
  await outfits.logWear({ wearId: 'w-1', garmentIds: ['g-1', 'g-2'], wornOn: '2026-12-11', occasion: 'office', score: 82 });
  expect(fakeBackend.state.wears).toEqual([
    { id: 'w-1', wornOn: '2026-12-11', occasion: 'office', score: 82, garmentIds: ['g-1', 'g-2'] },
  ]);

  await outfits.saveOutfit(['g-1', 'g-2'], 82, { name: 'Monday', occasion: null });
  await outfits.saveOutfit(['g-3', 'g-4'], null, { name: null, occasion: 'going_out' });
  const [newest, older] = await saved.listSavedOutfits();
  expect(newest).toMatchObject({ id: 'outfit-2', garmentIds: ['g-3', 'g-4'], score: null, name: null, occasion: 'going_out' });
  expect(older).toMatchObject({ id: 'outfit-1', garmentIds: ['g-1', 'g-2'], score: 82, name: 'Monday', occasion: null });

  await saved.renameSavedOutfit('outfit-1', { name: 'Tuesday', occasion: 'office' });
  await saved.deleteSavedOutfit('outfit-2');
  expect(await saved.listSavedOutfits()).toEqual([expect.objectContaining({ id: 'outfit-1', name: 'Tuesday', occasion: 'office' })]);
});

test('planOutfit replaces the day; listPlans and listWears filter by day; removePlan and deleteWear remove', async () => {
  await plans.planOutfit({ day: '2026-12-12', garmentIds: ['g-1', 'g-2'], occasion: null });
  await plans.planOutfit({ day: '2026-12-14', garmentIds: ['g-3', 'g-4'], occasion: null });
  await plans.planOutfit({ day: '2026-12-12', garmentIds: ['g-5', 'g-6'], occasion: 'office' });
  expect(await plans.listPlans('2026-12-12', '2026-12-13')).toEqual([
    { id: 'plan-3', day: '2026-12-12', garmentIds: ['g-5', 'g-6'], occasion: 'office' },
  ]);
  await plans.removePlan('plan-2');
  expect(await plans.listPlans('2026-12-01', '2026-12-31')).toHaveLength(1);

  await outfits.logWear({ wearId: 'w-1', garmentIds: ['g-1', 'g-2'], wornOn: '2026-12-01', occasion: null, score: null });
  await outfits.logWear({ wearId: 'w-2', garmentIds: ['g-1', 'g-2'], wornOn: '2026-12-10', occasion: null, score: null });
  expect((await wears.listWears('2026-12-05', '2026-12-10')).map((wear) => wear.id)).toEqual(['w-2']);
  await wears.deleteWear('user-1', 'w-2');
  expect(await wears.listWears('2026-12-01', '2026-12-31')).toHaveLength(1);
});

test('getProfile, saveProfile merge; fetchQuotaStatus answers the seeded status', async () => {
  expect(await profile.getProfile('user-1')).toBeNull();

  fakeBackend.reset({
    profile: { user_id: 'user-1', city_name: null } as Profile,
    quota: quotaStatus({ lucky: { used: 2, limit: 10, resetsAt: null } }),
  });
  expect(await profile.saveProfile('user-1', { city_name: 'Madrid' })).toEqual({ ok: true });
  expect(await profile.getProfile('user-1')).toMatchObject({ user_id: 'user-1', city_name: 'Madrid' });
  expect(await quota.fetchQuotaStatus('2026-12-11')).toEqual(quotaStatus({ lucky: { used: 2, limit: 10, resetsAt: null } }));
});
