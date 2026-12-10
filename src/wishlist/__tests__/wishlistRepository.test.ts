import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database } from '../../lib/database.types';
import { removeWishlistItem, saveWishlistItemBytes, WISHLIST_LIMIT, type WishlistInput } from '../wishlistRepository';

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

type Failure = { status: number; code?: string };
type World = { saved?: number; count?: Failure; upload?: Failure; insert?: Failure; remove?: Failure; stored?: boolean | 'unreadable' };

/** Records each step in order; a step fails with the world's status for it. */
function fakeClient(world: World = {}): { client: SupabaseClient<Database>; steps: string[]; rows: unknown[] } {
  const steps: string[] = [];
  const rows: unknown[] = [];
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
        return { neq: () => (steps.push('count'), answer(world.count, { count: world.saved ?? 0 })) };
      }
      return {
        eq: () => {
          steps.push('look');
          return world.stored === 'unreadable' ? answer({ status: 0 }) : answer(undefined, { data: world.stored === true ? [{ id: 'item-1' }] : [] });
        },
      };
    },
    upsert: (row: unknown) => {
      steps.push('insert');
      rows.push(row);
      return answer(world.insert);
    },
    delete: () => ({ eq: () => (steps.push('delete'), answer(undefined)) }),
  };
  const client = { storage: { from: () => bucket }, from: () => table };
  return { client: client as unknown as SupabaseClient<Database>, steps, rows };
}

const save = (client: SupabaseClient<Database>) => saveWishlistItemBytes('user-1', 'item-1', INPUT, PHOTOS, client);

describe('saveWishlistItemBytes', () => {
  test('uploads both photos under wishlist/, then inserts the item with the check’s result', async () => {
    const { client, steps, rows } = fakeClient();
    expect(await save(client)).toEqual({ ok: true });
    expect(steps).toEqual(['count', `upload ${FULL}`, `upload ${THUMB}`, 'insert']);
    expect(rows).toEqual([
      {
        id: 'item-1',
        user_id: 'user-1',
        ...INPUT.attributes,
        verdict: 'think',
        duplicate_ids: ['garment-1'],
        new_outfits: 6,
        price: 129900,
        currency: 'COP',
        brand: 'Acme',
        note: 'Wait for the sale',
      },
    ]);
  });

  test('a full wishlist is said before anything is uploaded', async () => {
    const { client, steps } = fakeClient({ saved: WISHLIST_LIMIT });
    expect(await save(client)).toEqual({ ok: false, error: 'full' });
    expect(steps).toEqual(['count']);
  });

  test('offline, nothing is uploaded', async () => {
    const { client, steps } = fakeClient({ count: { status: 0 } });
    expect(await save(client)).toEqual({ ok: false, error: 'network' });
    expect(steps).toEqual(['count']);
  });

  test('a refused insert takes its photos away again', async () => {
    const { client, steps } = fakeClient({ insert: { status: 400, code: '23514' } });
    expect(await save(client)).toEqual({ ok: false, error: 'invalid' });
    expect(steps.slice(-2)).toEqual(['look', `remove ${FULL} ${THUMB}`]);
  });

  test('a failed upload takes away what was uploaded, and inserts nothing', async () => {
    const { client, steps } = fakeClient({ upload: { status: 500 } });
    expect(await save(client)).toEqual({ ok: false, error: 'unknown' });
    expect(steps).toEqual(['count', `upload ${FULL}`, 'look', `remove ${FULL} ${THUMB}`]);
  });

  test('an insert whose answer was lost is saved: its photos stay', async () => {
    const { client, steps } = fakeClient({ insert: { status: 0 }, stored: true });
    expect(await save(client)).toEqual({ ok: true });
    expect(steps.at(-1)).toBe('look');
  });

  test('when the item can’t be looked up, its photos stay for the retry', async () => {
    const { client, steps } = fakeClient({ insert: { status: 0 }, stored: 'unreadable' });
    expect(await save(client)).toEqual({ ok: false, error: 'network' });
    expect(steps.at(-1)).toBe('look');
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
