jest.mock('../../lib/supabase', () => ({
  supabase: { auth: {} },
}));

import { filterSaved, outfitName, SAVED_LIMIT, SAVED_NAME_MAX, savedOccasions } from '../savedList';
import { deleteSavedOutfit, listSavedOutfits, renameSavedOutfit, type SavedOutfit } from '../savedOutfits';

type Client = NonNullable<Parameters<typeof listSavedOutfits>[0]>;

function fakeClient(rows: { data: unknown; error: unknown; status?: number }) {
  const settled = () => Promise.resolve({ status: 200, ...rows });
  const builder: Record<string, jest.Mock> = Object.assign(
    { then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => settled().then(resolve, reject) },
    Object.fromEntries(
      ['select', 'not', 'order', 'limit', 'eq', 'delete', 'update'].map((method) => [method, jest.fn(() => builder)]),
    ),
  );
  const from = jest.fn(() => builder);
  return { client: { from } as unknown as Client, from, builder };
}

describe('listSavedOutfits', () => {
  test('selects saved outfits with their items, newest first, capped', async () => {
    const { client, from, builder } = fakeClient({
      data: [
        {
          id: 'o-2',
          saved_at: '2026-11-20T10:00:00Z',
          score: 82,
          name: 'Friday dinner',
          occasion: 'going_out',
          outfit_items: [{ garment_id: 'g-1' }, { garment_id: 'g-2' }],
        },
        { id: 'o-1', saved_at: '2026-11-01T10:00:00Z', score: null, name: null, occasion: null, outfit_items: [{ garment_id: 'g-3' }] },
      ],
      error: null,
    });

    const result = await listSavedOutfits(client);

    expect(from).toHaveBeenCalledWith('outfits');
    expect(builder['select']).toHaveBeenCalledWith('id, saved_at, score, name, occasion, outfit_items(garment_id)');
    expect(builder['not']).toHaveBeenCalledWith('saved_at', 'is', null);
    expect(builder['order']).toHaveBeenNthCalledWith(1, 'saved_at', { ascending: false });
    expect(builder['limit']).toHaveBeenCalledWith(SAVED_LIMIT);
    expect(result).toEqual([
      { id: 'o-2', savedAt: '2026-11-20T10:00:00Z', score: 82, garmentIds: ['g-1', 'g-2'], name: 'Friday dinner', occasion: 'going_out' },
      { id: 'o-1', savedAt: '2026-11-01T10:00:00Z', score: null, garmentIds: ['g-3'], name: null, occasion: null },
    ]);
  });

  test('throws on a failed read', async () => {
    const { client } = fakeClient({ data: null, error: { code: '', message: 'offline' }, status: 0 });
    await expect(listSavedOutfits(client)).rejects.toBeTruthy();
  });
});

describe('deleteSavedOutfit', () => {
  test('deletes the outfit row by id (its items cascade)', async () => {
    const { client, from, builder } = fakeClient({ data: [{ id: 'o-1' }], error: null });

    expect(await deleteSavedOutfit('o-1', client)).toEqual({ ok: true });
    expect(from).toHaveBeenCalledWith('outfits');
    expect(builder['delete']).toHaveBeenCalled();
    expect(builder['eq']).toHaveBeenCalledWith('id', 'o-1');
  });

  test('a delete that reaches no row (gone, worn, or not the caller’s) is an error', async () => {
    const { client } = fakeClient({ data: [], error: null });
    expect(await deleteSavedOutfit('o-1', client)).toEqual({ ok: false, error: 'unknown' });
  });

  test('a fetch failure maps to network', async () => {
    const { client } = fakeClient({ data: null, error: { code: '', message: 'offline' }, status: 0 });
    expect(await deleteSavedOutfit('o-1', client)).toEqual({ ok: false, error: 'network' });
  });
});

describe('renameSavedOutfit', () => {
  test('updates only the name and the occasion of that outfit', async () => {
    const { client, from, builder } = fakeClient({ data: [{ id: 'o-1' }], error: null });

    expect(await renameSavedOutfit('o-1', { name: 'Monday office', occasion: 'office' }, client)).toEqual({ ok: true });
    expect(from).toHaveBeenCalledWith('outfits');
    expect(builder['update']).toHaveBeenCalledWith({ name: 'Monday office', occasion: 'office' });
    expect(builder['eq']).toHaveBeenCalledWith('id', 'o-1');
  });

  test('a rename that reaches no row (gone, worn, or not the caller’s) is an error, as a delete is', async () => {
    const { client } = fakeClient({ data: [], error: null });
    expect(await renameSavedOutfit('o-1', { name: null, occasion: null }, client)).toEqual({ ok: false, error: 'unknown' });
  });
});

describe('names and occasions', () => {
  const saved = (id: string, occasion: SavedOutfit['occasion']): SavedOutfit => ({
    id,
    savedAt: '2026-11-20T10:00:00Z',
    score: null,
    garmentIds: [],
    name: null,
    occasion,
  });

  test('a name is trimmed, and a blank one is none', () => {
    expect(SAVED_NAME_MAX).toBe(40);
    expect(outfitName('  Friday dinner  ')).toBe('Friday dinner');
    expect(outfitName('   ')).toBeNull();
  });

  test('the filter offers the occasions present, in the catalog order', () => {
    expect(savedOccasions([saved('1', 'sport'), saved('2', null), saved('3', 'office'), saved('4', 'sport')])).toEqual(['office', 'sport']);
  });

  test('filtering keeps the occasion asked for; none keeps all', () => {
    const list = [saved('1', 'sport'), saved('2', null), saved('3', 'office')];
    expect(filterSaved(list, 'office').map((outfit) => outfit.id)).toEqual(['3']);
    expect(filterSaved(list, null)).toBe(list);
  });
});
