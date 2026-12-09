// integration/laundry.int.test.ts
//
// The laundry through supabase-js, the way the app reaches it: `garment_slot()` agrees with the app
// catalog for every category, `log_wear` (the path an offline-queued wear takes too) moves a worn
// t-shirt to the laundry, a bulk `updateGarments` back to available resets its count, and a bulk
// update naming another user's garment reports it failed and leaves it alone.

import { randomUUID } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import { GARMENT_CATEGORIES, slotOf } from '../src/closet/catalog';
import { updateGarments } from '../src/closet/garmentRepository';
import type { Database } from '../src/lib/database.types';
import { logWear } from '../src/outfits/outfitRepository';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, serviceClient, uniqueEmail } from './helpers';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;

const PASSWORD = 'Password123!';
const createdUserIds: string[] = [];
let clientA: Client;
let clientB: Client;
const tee = randomUUID();
const jeans = randomUUID();
const otherTee = randomUUID();

async function signedIn(label: string): Promise<Client> {
  const email = uniqueEmail(label);
  createdUserIds.push(await createUser(email, PASSWORD));
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  return client;
}

/** Inserted as the app does (only the id), then categorized with the service role. */
async function addGarment(client: Client, id: string, category: Database['public']['Enums']['garment_category']): Promise<void> {
  expect((await client.from('garments').insert({ id })).error).toBeNull();
  const update = await serviceClient()
    .from('garments')
    .update({ category, extraction_status: 'done', reviewed_at: new Date().toISOString() })
    .eq('id', id);
  expect(update.error).toBeNull();
}

async function laundryState(id: string): Promise<{ status: string; wears_since_wash: number; washed_at: string | null } | null> {
  const { data, error } = await serviceClient()
    .from('garments')
    .select('status, wears_since_wash, washed_at')
    .eq('id', id)
    .maybeSingle();
  expect(error).toBeNull();
  return data;
}

beforeAll(async () => {
  clientA = await signedIn('laundry-a');
  clientB = await signedIn('laundry-b');
  await addGarment(clientA, tee, 't_shirt');
  await addGarment(clientA, jeans, 'jeans');
  await addGarment(clientB, otherTee, 't_shirt');
});

afterAll(async () => {
  for (const id of createdUserIds) await deleteUser(id);
});

test('garment_slot agrees with the app catalog for every category', async () => {
  const service = serviceClient();
  for (const category of GARMENT_CATEGORIES) {
    const { data, error } = await service.rpc('garment_slot', { p_category: category });
    expect(error).toBeNull();
    expect({ category, slot: data }).toEqual({ category, slot: slotOf(category) });
  }
});

test('two logged wears send a t-shirt to the laundry, and a bulk "available" resets it', async () => {
  const day = new Date().toISOString().slice(0, 10);
  for (let wear = 0; wear < 2; wear += 1) {
    expect(
      await logWear({ wearId: randomUUID(), garmentIds: [tee, jeans], wornOn: day, occasion: null, score: null }, clientA),
    ).toEqual({ ok: true });
  }
  expect(await laundryState(tee)).toEqual({ status: 'laundry', wears_since_wash: 2, washed_at: null });
  expect(await laundryState(jeans)).toEqual(expect.objectContaining({ status: 'available', wears_since_wash: 2 }));

  expect(await updateGarments([tee], { status: 'available' }, clientA)).toEqual({ done: [tee], failed: [], error: null });

  const washed = await laundryState(tee);
  expect(washed).toEqual(expect.objectContaining({ status: 'available', wears_since_wash: 0 }));
  expect(washed?.washed_at).not.toBeNull();
});

test("a bulk update naming another user's garment reports it failed and leaves it alone", async () => {
  const result = await updateGarments([jeans, otherTee], { status: 'lent' }, clientA);

  expect(result).toEqual({ done: [jeans], failed: [otherTee], error: 'unknown' });
  expect(await laundryState(otherTee)).toEqual(expect.objectContaining({ status: 'available' }));
  expect((await clientB.from('garments').select('status').eq('id', otherTee).single()).data).toEqual({ status: 'available' });
});

test('a client still cannot write the count itself', async () => {
  const { error } = await clientA.from('garments').update({ wears_since_wash: 0 }).eq('id', jeans);

  expect(error?.code).toBe('42501');
});
