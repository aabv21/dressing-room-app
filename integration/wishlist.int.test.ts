// integration/wishlist.int.test.ts
//
// The wishlist on the local stack: a saved item and its photos under RLS, `buy-check` comparing it again
// without Claude, the export, and a bought item inserted as a garment that skips the extraction.
//
// Needs the Edge Runtime: `pnpm db:start` (or `db:start:ci`, which keeps it) and `pnpm env:local`.

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { SupabaseClient } from '@supabase/supabase-js';

import type { SavedAttributes } from '../supabase/functions/_shared/savedAttributes.ts';
import { exportData } from '../src/account/accountClient';
import { signInWithEmail } from '../src/auth/emailAuth';
import { insertGarment } from '../src/closet/garmentRepository';
import type { Database } from '../src/lib/database.types';
import { listWishlist, removeWishlistItem, saveWishlistItemBytes } from '../src/wishlist/wishlistRepository';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, serviceClient, uniqueEmail } from './helpers';
import { type MockAnthropic, startMockAnthropic } from './mockAnthropic';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;

const PASSWORD = 'Password123!';
const FUNCTION_TIMEOUT_MS = 60_000;
/** Long enough for pg_net to deliver a queued extraction request. */
const EXTRACTION_WAIT_MS = 5_000;
const PHOTO = readFileSync(new URL('fixtures/garment.webp', import.meta.url));

const JEANS: SavedAttributes = {
  category: 'jeans',
  colors: ['navy'],
  pattern: 'solid',
  material: 'denim',
  formality: 2,
  seasons: ['autumn'],
  warmth: 2,
  fit: 'regular',
  occasions: ['university'],
};

let mock: MockAnthropic;
let owner: { id: string; client: Client };
let other: { id: string; client: Client };
const itemId = randomUUID();
const photoPath = (variant: 'full' | 'thumb'): string => `${owner.id}/wishlist/${itemId}/${variant}.webp`;
const today = (): string => new Date().toISOString().slice(0, 10);

async function signedInUser(label: string): Promise<{ id: string; client: Client }> {
  const email = uniqueEmail(label);
  const id = await createUser(email, PASSWORD);
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  return { id, client };
}

async function checkAgain(client: Client): Promise<{ status: number | undefined; body: unknown }> {
  const result = await client.functions.invoke<unknown>('buy-check', { body: { wishlistItemId: itemId, date: today(), language: 'en' } });
  return { status: result.response?.status, body: result.error === null ? result.data : null };
}

async function checksSpent(userId: string): Promise<number> {
  const { data } = await serviceClient().from('usage_counters').select('count').eq('user_id', userId).eq('kind', 'buy_check');
  return (data ?? []).reduce((sum, row) => sum + row.count, 0);
}

beforeAll(async () => {
  mock = await startMockAnthropic();
  owner = await signedInUser('wishlist-owner');
  other = await signedInUser('wishlist-other');
}, FUNCTION_TIMEOUT_MS);

afterAll(async () => {
  try {
    await mock.close();
  } finally {
    await deleteUser(owner.id);
    await deleteUser(other.id);
  }
});

test('the owner saves an item with its photos, and another user reaches neither', async () => {
  const photo = new Uint8Array(PHOTO);
  const input = { attributes: JEANS, price: 129900, currency: 'COP', brand: 'Acme', note: 'Wait for the sale', verdict: 'buy' as const, duplicateIds: [], newOutfits: 12 };
  // Twice, as a retry after a lost answer: still one item.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    expect(await saveWishlistItemBytes(owner.id, itemId, input, { full: photo, thumb: photo }, owner.client)).toEqual({ ok: true });
  }
  expect((await listWishlist(owner.client)).map(({ id }) => id)).toEqual([itemId]);
  // Edited before retrying: the earlier row takes the new values.
  const edited = { ...input, price: 99900, note: 'Seen on sale' };
  expect(await saveWishlistItemBytes(owner.id, itemId, edited, { full: photo, thumb: photo }, owner.client)).toEqual({ ok: true });
  expect(await listWishlist(owner.client)).toEqual([expect.objectContaining({ id: itemId, price: 99900, note: 'Seen on sale' })]);
  expect(await saveWishlistItemBytes(owner.id, itemId, input, { full: photo, thumb: photo }, owner.client)).toEqual({ ok: true });

  expect((await other.client.from('wishlist_items').select('id').eq('id', itemId)).data).toEqual([]);
  expect((await other.client.storage.from('garments').download(photoPath('full'))).error).not.toBeNull();
}, FUNCTION_TIMEOUT_MS);

test('a garment inserted with its attributes is done at once and never reaches Claude', async () => {
  const callsBefore = mock.calls();
  const id = randomUUID();
  await insertGarment(id, owner.id, { price: 129900, currency: 'COP', brand: 'Acme', notes: null, attributes: JEANS }, owner.client);
  await new Promise((resolve) => setTimeout(resolve, EXTRACTION_WAIT_MS));
  const { data } = await owner.client.from('garments').select('category, extraction_status, reviewed_at').eq('id', id).single();
  expect(data).toEqual({ category: 'jeans', extraction_status: 'done', reviewed_at: null });
  expect(mock.calls()).toBe(callsBefore);
}, FUNCTION_TIMEOUT_MS);

test('checking again finds the piece now owned, rewrites the result and spends one check, without Claude', async () => {
  const callsBefore = mock.calls();
  const { data: before } = await owner.client.from('wishlist_items').select('checked_at').eq('id', itemId).single();

  const { status, body } = await checkAgain(owner.client);

  expect(status).toBe(200);
  expect(body).toMatchObject({ kind: 'ok', verdict: 'skip', newOutfits: 0 });
  const { data: after } = await owner.client.from('wishlist_items').select('verdict, duplicate_ids, new_outfits, checked_at, note').eq('id', itemId).single();
  expect(after).toMatchObject({ verdict: 'skip', new_outfits: 0, note: 'Wait for the sale' });
  expect(after?.duplicate_ids).toHaveLength(1);
  expect(Date.parse(after?.checked_at ?? '')).toBeGreaterThan(Date.parse(before?.checked_at ?? ''));
  expect(await checksSpent(owner.id)).toBe(1);
  expect(mock.calls()).toBe(callsBefore);
}, FUNCTION_TIMEOUT_MS);

test('another user checking that item gets 404 and spends nothing', async () => {
  expect((await checkAgain(other.client)).status).toBe(404);
  expect(await checksSpent(other.id)).toBe(0);
}, FUNCTION_TIMEOUT_MS);

test('the export holds the item and signs its photos', async () => {
  const exported = await exportData(owner.client);
  if (!exported.ok) throw new Error(exported.error);
  expect(exported.result.wishlistItems).toEqual([expect.objectContaining({ id: itemId, brand: 'Acme' })]);
  expect(exported.result.wishlistPhotos).toEqual([
    { itemId, full: expect.stringContaining(photoPath('full')) as unknown, thumb: expect.stringContaining(photoPath('thumb')) as unknown },
  ]);
}, FUNCTION_TIMEOUT_MS);

test('removing the item takes its photos with it', async () => {
  expect(await removeWishlistItem(owner.id, itemId, owner.client)).toEqual({ ok: true });
  expect(await listWishlist(owner.client)).toEqual([]);
  const { data } = await serviceClient().storage.from('garments').list(`${owner.id}/wishlist/${itemId}`);
  expect(data).toEqual([]);
}, FUNCTION_TIMEOUT_MS);
