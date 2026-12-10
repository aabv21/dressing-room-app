import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database } from '../../lib/database.types';
import { removeWishlistItem, saveWishlistItemBytes, settleWishlistPhotos, WISHLIST_LIMIT, type WishlistInput } from '../wishlistRepository';

jest.mock('../../lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-file-system', () => ({ File: jest.fn() }));

const FULL = 'user-1/wishlist/item-1/full.webp';
const THUMB = 'user-1/wishlist/item-1/thumb.webp';
const PHOTOS = { full: new Uint8Array([1, 2]), thumb: new Uint8Array([3]) };
const INPUT: WishlistInput = {
  attributes: {
    category: 'jeans',
    colors: ['navy'],
    pattern: 'solid',
    material: 'denim',
    formality: 2,
    seasons: ['autumn'],
    warmth: 2,
    fit: 'regular',
    occasions: ['university'],
  },
  verdict: 'think',
  duplicateIds: ['garment-1'],
  newOutfits: 6,
  price: 129900,
  currency: 'COP',
  brand: 'Acme',
  note: 'Wait for the sale',
};

const EXTRAS = { price: INPUT.price, currency: INPUT.currency, brand: INPUT.brand, note: INPUT.note };

type Failure = { status: number; code?: string };
type World = {
  /** The other items' count at each count, the last one repeated. */
  saved?: number[];
  count?: Failure;
  upload?: Failure;
  insert?: Failure;
  remove?: Failure;
  update?: Failure;
  /** The row a lookup finds; `unreadable` when the lookup itself fails. */
  stored?: typeof EXTRAS | 'unreadable';
  /** The insert met a row with this id and left it alone. */
  existed?: boolean;
};

/** Records each step in order; a step fails with the world's status for it. */
function fakeClient(world: World = {}): { client: SupabaseClient<Database>; steps: string[]; rows: unknown[]; updates: unknown[] } {
  const steps: string[] = [];
  const rows: unknown[] = [];
  const updates: unknown[] = [];
  const counts = [...(world.saved ?? [0])];
  const answer = (failure: Failure | undefined, rest: object = {}) =>
    Promise.resolve(failure === undefined ? { error: null, status: 200, ...rest } : { error: { code: failure.code ?? '', status: failure.status }, status: failure.status });
  const bucket = {
    upload: (path: string) => {
      steps.push(`upload ${path}`);
      return answer(world.upload);
    },
    remove: (paths: string[]) => {
      steps.push(`remove ${paths.join(' ')}`);
      return answer(world.remove);
    },
  };
  const table = {
    select: (_columns: string, options?: { head?: boolean }) => {
      if (options?.head === true) {
        return { neq: () => (steps.push('count'), answer(world.count, { count: counts.length > 1 ? counts.shift() : counts[0] })) };
      }
      return {
        eq: () => {
          steps.push('look');
          return world.stored === 'unreadable' ? answer({ status: 0 }) : answer(undefined, { data: world.stored === undefined ? [] : [world.stored] });
        },
      };
    },
    upsert: (row: unknown) => ({
      select: () => {
        steps.push('insert');
        rows.push(row);
        return answer(world.insert, { data: world.existed === true ? [] : [{ id: 'item-1' }] });
      },
    }),
    update: (values: unknown) => ({
      eq: () => ({
        select: () => {
          steps.push('update');
          updates.push(values);
          return answer(world.update, { data: [{ id: 'item-1' }] });
        },
      }),
    }),
    delete: () => ({ eq: () => (steps.push('delete'), answer(undefined)) }),
  };
  const client = { storage: { from: () => bucket }, from: () => table };
  return { client: client as unknown as SupabaseClient<Database>, steps, rows, updates };
}

const save = (client: SupabaseClient<Database>) => saveWishlistItemBytes('user-1', 'item-1', INPUT, PHOTOS, client);
const REMOVE = `remove ${FULL} ${THUMB}`;

describe('saveWishlistItemBytes', () => {
  test('uploads both photos under wishlist/, then inserts the item with the check’s result', async () => {
    const { client, steps, rows } = fakeClient();
    expect(await save(client)).toEqual({ ok: true });
    expect(steps).toEqual(['count', `upload ${FULL}`, `upload ${THUMB}`, 'insert']);
    expect(rows).toEqual([
      { id: 'item-1', user_id: 'user-1', ...INPUT.attributes, verdict: 'think', duplicate_ids: ['garment-1'], new_outfits: 6, ...EXTRAS },
    ]);
  });

  // Unsettled though nothing was sent: an earlier attempt under this id may have left photos.
  test('a full wishlist is said before anything is uploaded', async () => {
    const { client, steps } = fakeClient({ saved: [WISHLIST_LIMIT] });
    expect(await save(client)).toEqual({ ok: false, error: 'full', settled: false });
    expect(steps).toEqual(['count']);
  });

  test('filled by another phone meanwhile, it says the list is full, not that values were rejected', async () => {
    const { client, steps } = fakeClient({ saved: [WISHLIST_LIMIT - 1, WISHLIST_LIMIT], insert: { status: 400, code: '23514' } });
    expect(await save(client)).toEqual({ ok: false, error: 'full', settled: true });
    expect(steps).toContain(REMOVE);
  });

  test('a refused value is still a refused value', async () => {
    const { client, steps } = fakeClient({ insert: { status: 400, code: '23514' } });
    expect(await save(client)).toEqual({ ok: false, error: 'invalid', settled: true });
    expect(steps).toContain(REMOVE);
  });

  test('offline from the start, nothing is uploaded', async () => {
    const { client, steps } = fakeClient({ count: { status: 0 } });
    expect(await save(client)).toEqual({ ok: false, error: 'network', settled: false });
    expect(steps).toEqual(['count']);
  });

  test('a failed upload takes away what was uploaded, and inserts nothing', async () => {
    const { client, steps } = fakeClient({ upload: { status: 500 } });
    expect(await save(client)).toEqual({ ok: false, error: 'unknown', settled: true });
    expect(steps).toEqual(['count', `upload ${FULL}`, 'look', REMOVE]);
  });

  test('an insert whose answer was lost is saved: its photos stay', async () => {
    const { client, steps } = fakeClient({ insert: { status: 0 }, stored: EXTRAS });
    expect(await save(client)).toEqual({ ok: true });
    expect(steps.at(-1)).toBe('look');
  });

  test('offline at the insert, the save is left unsettled for a later look', async () => {
    const { client, steps } = fakeClient({ insert: { status: 0 }, stored: 'unreadable' });
    expect(await save(client)).toEqual({ ok: false, error: 'network', settled: false });
    expect(steps.at(-1)).toBe('look');
  });

  test('photos that couldn’t be taken away leave it unsettled too', async () => {
    const { client } = fakeClient({ insert: { status: 500 }, remove: { status: 0 } });
    expect(await save(client)).toEqual({ ok: false, error: 'unknown', settled: false });
  });

  test('a retry that finds its earlier row writes what the user has now', async () => {
    const { client, updates } = fakeClient({ existed: true, stored: { ...EXTRAS, price: 99, note: 'old' } });
    expect(await save(client)).toEqual({ ok: true });
    expect(updates).toEqual([EXTRAS]);
  });

  test('and never says saved when that write fails', async () => {
    const { client } = fakeClient({ existed: true, stored: { ...EXTRAS, note: 'old' }, update: { status: 0 } });
    expect(await save(client)).toEqual({ ok: false, error: 'network', settled: true });
  });
});

describe('settleWishlistPhotos: a save that ended unknown, looked at later', () => {
  test('with a row, its photos stay', async () => {
    const { client, steps } = fakeClient({ stored: EXTRAS });
    expect(await settleWishlistPhotos('user-1', 'item-1', client)).toBe(true);
    expect(steps).toEqual(['look']);
  });

  test('without one, they go', async () => {
    const { client, steps } = fakeClient();
    expect(await settleWishlistPhotos('user-1', 'item-1', client)).toBe(true);
    expect(steps).toEqual(['look', REMOVE]);
  });

  test('a failed look or removal is not settled, and a failed look removes nothing', async () => {
    const offline = fakeClient({ stored: 'unreadable' });
    expect(await settleWishlistPhotos('user-1', 'item-1', offline.client)).toBe(false);
    expect(offline.steps).toEqual(['look']);
    expect(await settleWishlistPhotos('user-1', 'item-1', fakeClient({ remove: { status: 0 } }).client)).toBe(false);
  });
});

describe('removeWishlistItem', () => {
  test('removes the photos first, then the row', async () => {
    const { client, steps } = fakeClient();
    expect(await removeWishlistItem('user-1', 'item-1', client)).toEqual({ ok: true });
    expect(steps).toEqual([`remove ${FULL} ${THUMB}`, 'delete']);
  });

  test('keeps the row when the photos can’t be removed, so a retry finishes', async () => {
    const { client, steps } = fakeClient({ remove: { status: 0 } });
    expect(await removeWishlistItem('user-1', 'item-1', client)).toEqual({ ok: false, error: 'network' });
    expect(steps).not.toContain('delete');
  });
});
