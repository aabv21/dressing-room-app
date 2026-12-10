jest.mock('../../lib/supabase', () => ({
  supabase: { auth: {} },
}));

jest.mock('expo-file-system', () => ({
  File: jest.fn(function File(this: { uri: string; bytes: () => Promise<Uint8Array> }, uri: string) {
    this.uri = uri;
    this.bytes = () => Promise.resolve(new Uint8Array(uri.includes('thumb') ? [7] : [1, 2, 3]));
  }),
}));

import {
  attachWearPhoto,
  deleteWear,
  listWears,
  removeWearPhoto,
  wearPhotoPath,
  WEARS_MAX_PAGES,
  WEARS_PAGE_SIZE,
} from '../wearsRepository';

type Client = NonNullable<Parameters<typeof listWears>[2]>;

function fakeClient(
  rows: { data: unknown; error: unknown; status?: number } = { data: [], error: null, status: 200 },
  storage: { remove?: { data: unknown; error: unknown }; upload?: { data: unknown; error: unknown } } = {},
) {
  const settled = () => {
    calls.push('db.settled');
    return Promise.resolve({ status: 200, ...rows });
  };
  const builder: Record<string, jest.Mock> = Object.assign(
    { then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => settled().then(resolve, reject) },
    Object.fromEntries(
      ['select', 'gte', 'lte', 'order', 'range', 'eq', 'delete', 'update'].map((method) => [
        method,
        jest.fn(() => {
          calls.push(`db.${method}`);
          return builder;
        }),
      ]),
    ),
  );
  const from = jest.fn(() => builder);
  const remove = jest.fn(() => {
    calls.push('storage.remove');
    return Promise.resolve(storage.remove ?? { data: [], error: null });
  });
  const upload = jest.fn((path: string) => {
    calls.push(`storage.upload ${path}`);
    return Promise.resolve(storage.upload ?? { data: { path }, error: null });
  });
  const storageFrom = jest.fn(() => ({ remove, upload }));
  return { client: { from, storage: { from: storageFrom } } as unknown as Client, from, builder, remove, upload, storageFrom };
}

const calls: string[] = [];

beforeEach(() => {
  calls.length = 0;
});

describe('listWears', () => {
  test('selects wears joined to their outfit items, filtered by date, newest first', async () => {
    const { client, from, builder } = fakeClient({
      data: [
        {
          id: 'w-2',
          worn_on: '2026-11-09',
          occasion: 'office',
          score: 82,
          photo_updated_at: '2026-11-09T20:00:00+00:00',
          outfits: { outfit_items: [{ garment_id: 'g-1' }, { garment_id: 'g-2' }] },
        },
        {
          id: 'w-1',
          worn_on: '2026-11-01',
          occasion: null,
          score: null,
          photo_updated_at: null,
          outfits: { outfit_items: [{ garment_id: 'g-3' }] },
        },
      ],
      error: null,
    });

    const result = await listWears('2026-11-01', '2026-11-09', client);

    expect(from).toHaveBeenCalledWith('wears');
    expect(builder['select']).toHaveBeenCalledWith(
      'id, worn_on, occasion, score, photo_updated_at, outfit_id, outfits(outfit_items(garment_id))',
    );
    expect(builder['gte']).toHaveBeenCalledWith('worn_on', '2026-11-01');
    expect(builder['lte']).toHaveBeenCalledWith('worn_on', '2026-11-09');
    expect(builder['order']).toHaveBeenNthCalledWith(1, 'worn_on', { ascending: false });
    expect(builder['order']).toHaveBeenNthCalledWith(2, 'created_at', { ascending: false });
    // A total order, so consecutive pages never repeat or skip a row.
    expect(builder['order']).toHaveBeenNthCalledWith(3, 'id', { ascending: false });
    expect(builder['range']).toHaveBeenCalledWith(0, WEARS_PAGE_SIZE - 1);
    expect(result).toEqual([
      {
        id: 'w-2',
        wornOn: '2026-11-09',
        occasion: 'office',
        score: 82,
        photoAt: '2026-11-09T20:00:00+00:00',
        garmentIds: ['g-1', 'g-2'],
      },
      { id: 'w-1', wornOn: '2026-11-01', occasion: null, score: null, photoAt: null, garmentIds: ['g-3'] },
    ]);
  });

  test('a wear whose outfit join is missing gets an empty garment list', async () => {
    const { client } = fakeClient({
      data: [{ id: 'w-1', worn_on: '2026-11-01', occasion: null, score: null, photo_updated_at: null, outfits: null }],
      error: null,
    });

    const result = await listWears('2026-11-01', '2026-11-01', client);

    expect(result).toEqual([{ id: 'w-1', wornOn: '2026-11-01', occasion: null, score: null, photoAt: null, garmentIds: [] }]);
  });

  test('throws on error', async () => {
    const { client } = fakeClient({ data: null, error: new Error('boom') });

    await expect(listWears('2026-11-01', '2026-11-09', client)).rejects.toThrow('boom');
  });
});

/** A fake client holding `total` wears (newest first) that answers each `.range(a, b)` with that slice. */
function pagedClient(total: number, failOnPage?: number) {
  const ranges: [number, number][] = [];
  const row = (index: number) => ({
    id: `w-${String(index)}`,
    worn_on: '2026-11-09',
    occasion: null,
    score: null,
    outfits: { outfit_items: [{ garment_id: 'g-1' }] },
  });
  const from = jest.fn(() => {
    let range: [number, number] = [0, Number.MAX_SAFE_INTEGER];
    const builder: Record<string, unknown> = {
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
        const [start, end] = range;
        const page = ranges.length - 1;
        const result =
          page === failOnPage
            ? { data: null, error: new Error('page failed'), status: 500 }
            : {
                data: Array.from({ length: Math.max(0, Math.min(end, total - 1) - start + 1) }, (_, offset) => row(start + offset)),
                error: null,
                status: 200,
              };
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    const chain = jest.fn(() => builder);
    Object.assign(builder, {
      select: chain,
      gte: chain,
      lte: chain,
      order: chain,
      range: jest.fn((start: number, end: number) => {
        range = [start, end];
        ranges.push(range);
        return builder;
      }),
    });
    return builder;
  });
  return { client: { from } as unknown as Client, ranges };
}

describe('listWears paging', () => {
  test('reads pages of 1000 until one comes back short, keeping the order', async () => {
    const { client, ranges } = pagedClient(2500);

    const result = await listWears('2025-11-09', '2026-11-09', client);

    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    expect(result).toHaveLength(2500);
    expect(result[0]?.id).toBe('w-0');
    expect(result[1000]?.id).toBe('w-1000');
    expect(result.at(-1)?.id).toBe('w-2499');
  });

  test('a full last page is followed by one empty page', async () => {
    const { client, ranges } = pagedClient(1000);

    const result = await listWears('2025-11-09', '2026-11-09', client);

    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    expect(result).toHaveLength(1000);
  });

  test(`stops after ${String(WEARS_MAX_PAGES)} pages`, async () => {
    const { client, ranges } = pagedClient(1_000_000);

    const result = await listWears('2025-11-09', '2026-11-09', client);

    expect(ranges).toHaveLength(WEARS_MAX_PAGES);
    expect(result).toHaveLength(WEARS_MAX_PAGES * WEARS_PAGE_SIZE);
  });

  test('a wear repeated across pages (a write between two pages) is kept once', async () => {
    const row = (id: string) => ({ id, worn_on: '2026-11-09', occasion: null, score: null, outfit_id: 'o', outfits: null });
    const pages = [Array.from({ length: 1000 }, (_, i) => row(`w-${String(i)}`)), [row('w-999'), row('w-1000')]];
    const builder: Record<string, unknown> = {};
    const chain = jest.fn(() => builder);
    Object.assign(builder, { select: chain, gte: chain, lte: chain, order: chain, range: chain });
    builder.then = (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ data: pages.shift() ?? [], error: null, status: 200 }).then(resolve);
    const client = { from: jest.fn(() => builder) } as unknown as Client;

    const result = await listWears('2025-11-09', '2026-11-09', client);

    expect(result).toHaveLength(1001);
    expect(result.filter((wear) => wear.id === 'w-999')).toHaveLength(1);
  });

  test('a failed later page throws, returning nothing partial', async () => {
    const { client } = pagedClient(2500, 1);

    await expect(listWears('2025-11-09', '2026-11-09', client)).rejects.toThrow('page failed');
  });
});

const PHOTOS = ['user-1/wears/w-1/full.webp', 'user-1/wears/w-1/thumb.webp'];

test('a wear photo lives in the user folder, under wears/<wear id>/', () => {
  expect(wearPhotoPath('user-1', 'w-1', 'full')).toBe('user-1/wears/w-1/full.webp');
  expect(wearPhotoPath('user-1', 'w-1', 'thumb')).toBe('user-1/wears/w-1/thumb.webp');
});

describe('deleteWear', () => {
  test('removes the photo pair from the bucket first, then the wear row by id', async () => {
    const { client, builder, remove, storageFrom } = fakeClient({ data: [{ id: 'w-1' }], error: null });

    expect(await deleteWear('user-1', 'w-1', client)).toEqual({ ok: true });
    expect(storageFrom).toHaveBeenCalledWith('garments');
    expect(remove).toHaveBeenCalledWith(PHOTOS);
    expect(builder['delete']).toHaveBeenCalled();
    expect(builder['eq']).toHaveBeenCalledWith('id', 'w-1');
    expect(calls.indexOf('storage.remove')).toBeLessThan(calls.indexOf('db.delete'));
  });

  test('a photo remove that never got an answer stops before the row (network)', async () => {
    const { client, builder } = fakeClient({ data: [{ id: 'w-1' }], error: null }, { remove: { data: null, error: { message: 'offline' } } });

    expect(await deleteWear('user-1', 'w-1', client)).toEqual({ ok: false, error: 'network' });
    expect(builder['delete']).not.toHaveBeenCalled();
  });

  test('a delete that reaches no row is an error', async () => {
    const { client } = fakeClient({ data: [], error: null });

    expect(await deleteWear('user-1', 'w-1', client)).toEqual({ ok: false, error: 'unknown' });
  });

  test('a rejected value maps to invalid, a fetch failure to network', async () => {
    const invalid = fakeClient({ data: null, error: { code: '23514', message: 'check' }, status: 400 });
    expect(await deleteWear('user-1', 'w-1', invalid.client)).toEqual({ ok: false, error: 'invalid' });

    const offline = fakeClient({ data: null, error: { code: '', message: 'offline' }, status: 0 });
    expect(await deleteWear('user-1', 'w-1', offline.client)).toEqual({ ok: false, error: 'network' });
  });
});

describe('attachWearPhoto', () => {
  const files = { fullUri: 'file:///uploads/full.webp', thumbUri: 'file:///uploads/thumb.webp' };

  test('uploads both sizes (replacing any), then stamps the wear and answers the stored time', async () => {
    const { client, builder, upload } = fakeClient({ data: [{ photo_updated_at: '2026-11-09T20:00:00+00:00' }], error: null });

    expect(await attachWearPhoto('user-1', 'w-1', files, client)).toEqual({ ok: true, photoAt: '2026-11-09T20:00:00+00:00' });
    expect(upload).toHaveBeenNthCalledWith(1, 'user-1/wears/w-1/full.webp', expect.any(ArrayBuffer), {
      contentType: 'image/webp',
      upsert: true,
    });
    expect(upload).toHaveBeenNthCalledWith(2, 'user-1/wears/w-1/thumb.webp', expect.any(ArrayBuffer), {
      contentType: 'image/webp',
      upsert: true,
    });
    expect(new Uint8Array((upload.mock.calls[1] as unknown[])[1] as ArrayBuffer)).toEqual(new Uint8Array([7]));
    // The server's clock, so the cache key never runs backwards on a phone with a wrong time.
    expect(builder['update']).toHaveBeenCalledWith({ photo_updated_at: 'now' });
    expect(builder['eq']).toHaveBeenCalledWith('id', 'w-1');
    expect(builder['select']).toHaveBeenCalledWith('photo_updated_at');
    expect(calls.indexOf('db.update')).toBeGreaterThan(calls.indexOf('storage.upload user-1/wears/w-1/thumb.webp'));
  });

  test('an upload with no answer is a network failure and the wear is left alone', async () => {
    const { client, builder } = fakeClient(
      { data: [{ photo_updated_at: 'x' }], error: null },
      { upload: { data: null, error: { message: 'offline' } } },
    );

    expect(await attachWearPhoto('user-1', 'w-1', files, client)).toEqual({ ok: false, error: 'network' });
    expect(builder['update']).not.toHaveBeenCalled();
  });

  test('a wear the update doesn\'t reach (deleted meanwhile) is an error', async () => {
    const { client } = fakeClient({ data: [], error: null });

    expect(await attachWearPhoto('user-1', 'w-1', files, client)).toEqual({ ok: false, error: 'unknown' });
  });
});

describe('removeWearPhoto', () => {
  test('removes the pair first, then clears the wear\'s photo', async () => {
    const { client, builder, remove } = fakeClient({ data: [{ id: 'w-1' }], error: null });

    expect(await removeWearPhoto('user-1', 'w-1', client)).toEqual({ ok: true });
    expect(remove).toHaveBeenCalledWith(PHOTOS);
    expect(builder['update']).toHaveBeenCalledWith({ photo_updated_at: null });
    expect(calls.indexOf('storage.remove')).toBeLessThan(calls.indexOf('db.update'));
  });

  test('offline, the column keeps pointing at the photo still stored', async () => {
    const { client, builder } = fakeClient({ data: [{ id: 'w-1' }], error: null }, { remove: { data: null, error: { message: 'offline' } } });

    expect(await removeWearPhoto('user-1', 'w-1', client)).toEqual({ ok: false, error: 'network' });
    expect(builder['update']).not.toHaveBeenCalled();
  });
});
