jest.mock('../../lib/supabase', () => ({
  supabase: { rpc: jest.fn() },
}));

import { logWear, saveOutfit, updateSavedOutfit } from '../outfitRepository';

type Client = NonNullable<Parameters<typeof logWear>[1]>;

function fakeClient(outcome: { data?: unknown; error?: unknown; status?: number } = {}) {
  const rpc = jest.fn(() =>
    Promise.resolve({ data: outcome.data ?? 'wear-1', error: outcome.error ?? null, status: outcome.status ?? 200 }),
  );
  return { client: { rpc } as unknown as Client, rpc };
}

const WEAR_ID = '11111111-1111-1111-1111-111111111111';
const NO_DETAILS = { name: null, occasion: null };

describe('logWear', () => {
  test('calls log_wear with the garment ids, date, occasion and score', async () => {
    const { client, rpc } = fakeClient();

    const result = await logWear(
      { wearId: WEAR_ID, garmentIds: ['g-1', 'g-2'], wornOn: '2026-11-08', occasion: 'office', score: 82 },
      client,
    );

    expect(result).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('log_wear', {
      p_wear_id: WEAR_ID,
      p_garment_ids: ['g-1', 'g-2'],
      p_worn_on: '2026-11-08',
      p_occasion: 'office',
      p_score: 82,
    });
  });

  test('omits occasion and score from the call when they are null', async () => {
    const { client, rpc } = fakeClient();

    await logWear({ wearId: WEAR_ID, garmentIds: ['g-1'], wornOn: '2026-11-08', occasion: null, score: null }, client);

    expect(rpc).toHaveBeenCalledWith('log_wear', {
      p_wear_id: WEAR_ID,
      p_garment_ids: ['g-1'],
      p_worn_on: '2026-11-08',
    });
  });

  test('a network error (status 0) maps to the network RequestResult', async () => {
    const { client } = fakeClient({ data: null, error: { code: '', message: 'offline' }, status: 0 });

    const result = await logWear(
      { wearId: WEAR_ID, garmentIds: ['g-1'], wornOn: '2026-11-08', occasion: null, score: null },
      client,
    );

    expect(result).toEqual({ ok: false, error: 'network' });
  });

  test.each([
    ['42501', "log_wear: one or more garments are not the caller's own"],
    ['22023', 'log_wear requires at least 2 distinct garment ids'],
  ])("log_wear's own refusal (%s) is invalid: retrying the same wear can never succeed", async (code, message) => {
    const { client } = fakeClient({ data: null, error: { code, message }, status: 403 });

    const result = await logWear(
      { wearId: WEAR_ID, garmentIds: ['g-1', 'g-2'], wornOn: '2026-11-08', occasion: null, score: null },
      client,
    );

    expect(result).toEqual({ ok: false, error: 'invalid' });
  });

  test("a permission error that isn't log_wear's own refusal stays unknown", async () => {
    const { client } = fakeClient({
      data: null,
      error: { code: '42501', message: 'permission denied for function log_wear' },
      status: 401,
    });

    const result = await logWear(
      { wearId: WEAR_ID, garmentIds: ['g-1', 'g-2'], wornOn: '2026-11-08', occasion: null, score: null },
      client,
    );

    expect(result).toEqual({ ok: false, error: 'unknown' });
  });
});

describe('saveOutfit', () => {
  test('calls save_outfit with the garment ids and the score shown', async () => {
    const { client, rpc } = fakeClient();

    expect(await saveOutfit(['g-1', 'g-2', 'g-3'], 82, NO_DETAILS, client)).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('save_outfit', { p_garment_ids: ['g-1', 'g-2', 'g-3'], p_score: 82 });
  });

  test('omits the score when there is none', async () => {
    const { client, rpc } = fakeClient();

    await saveOutfit(['g-1', 'g-2'], null, NO_DETAILS, client);
    expect(rpc).toHaveBeenCalledWith('save_outfit', { p_garment_ids: ['g-1', 'g-2'] });
  });

  test('sends the name and the occasion when given', async () => {
    const { client, rpc } = fakeClient();

    await saveOutfit(['g-1', 'g-2'], 70, { name: 'Friday dinner', occasion: 'going_out' }, client);
    expect(rpc).toHaveBeenCalledWith('save_outfit', {
      p_garment_ids: ['g-1', 'g-2'],
      p_score: 70,
      p_name: 'Friday dinner',
      p_occasion: 'going_out',
    });
  });

  test('a network error maps to the network RequestResult', async () => {
    const { client } = fakeClient({ data: null, error: { code: '', message: 'offline' }, status: 0 });

    expect(await saveOutfit(['g-1'], null, NO_DETAILS, client)).toEqual({ ok: false, error: 'network' });
  });
});

describe('updateSavedOutfit', () => {
  const SAVED_ID = '22222222-2222-2222-2222-222222222222';

  test('calls update_saved_outfit with the saved id, the new pieces and the score shown', async () => {
    const { client, rpc } = fakeClient({ data: SAVED_ID });

    expect(await updateSavedOutfit(SAVED_ID, ['g-1', 'g-3'], 74, NO_DETAILS, client)).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('update_saved_outfit', { p_outfit_id: SAVED_ID, p_garment_ids: ['g-1', 'g-3'], p_score: 74 });
  });

  test('omits the score when there is none', async () => {
    const { client, rpc } = fakeClient({ data: SAVED_ID });

    await updateSavedOutfit(SAVED_ID, ['g-1', 'g-2'], null, NO_DETAILS, client);
    expect(rpc).toHaveBeenCalledWith('update_saved_outfit', { p_outfit_id: SAVED_ID, p_garment_ids: ['g-1', 'g-2'] });
  });

  test('sends a new name and occasion; without them the saved ones stay', async () => {
    const { client, rpc } = fakeClient({ data: SAVED_ID });

    await updateSavedOutfit(SAVED_ID, ['g-1', 'g-2'], 60, { name: 'Brunch', occasion: 'home' }, client);
    expect(rpc).toHaveBeenCalledWith('update_saved_outfit', {
      p_outfit_id: SAVED_ID,
      p_garment_ids: ['g-1', 'g-2'],
      p_score: 60,
      p_name: 'Brunch',
      p_occasion: 'home',
    });
  });

  test.each([
    ['P0002', "update_saved_outfit: no saved outfit of the caller's with that id"],
    ['42501', "update_saved_outfit: one or more garments are not the caller's own"],
  ])("its own refusal (%s) is invalid: the saved outfit is gone or a piece isn't usable", async (code, message) => {
    const { client } = fakeClient({ data: null, error: { code, message }, status: 400 });

    expect(await updateSavedOutfit(SAVED_ID, ['g-1', 'g-2'], 70, NO_DETAILS, client)).toEqual({ ok: false, error: 'invalid' });
  });

  test('a network error maps to the network RequestResult', async () => {
    const { client } = fakeClient({ data: null, error: { code: '', message: 'offline' }, status: 0 });

    expect(await updateSavedOutfit(SAVED_ID, ['g-1', 'g-2'], null, NO_DETAILS, client)).toEqual({ ok: false, error: 'network' });
  });
});
