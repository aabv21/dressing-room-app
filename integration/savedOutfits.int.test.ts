// integration/savedOutfits.int.test.ts
//
// Saved outfits' name and occasion on the local stack: saved with the outfit, kept by "Save changes"
// unless new ones are given, renamed by the owner only.

import { randomUUID } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import type { Database } from '../src/lib/database.types';
import { saveOutfit, updateSavedOutfit } from '../src/outfits/outfitRepository';
import { listSavedOutfits, renameSavedOutfit } from '../src/outfits/savedOutfits';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, serviceClient, uniqueEmail } from './helpers';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;

const PASSWORD = 'Password123!';
const createdUserIds: string[] = [];
let userA: { id: string; client: Client };
let userB: { id: string; client: Client };
const tee = randomUUID();
const jeans = randomUUID();
const shoes = randomUUID();

async function signedIn(label: string): Promise<{ id: string; client: Client }> {
  const email = uniqueEmail(label);
  const id = await createUser(email, PASSWORD);
  createdUserIds.push(id);
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  return { id, client };
}

async function addGarment(client: Client, id: string, category: Database['public']['Enums']['garment_category']): Promise<void> {
  expect((await client.from('garments').insert({ id })).error).toBeNull();
  const update = await serviceClient().from('garments').update({ category, extraction_status: 'done' }).eq('id', id);
  expect(update.error).toBeNull();
}

beforeAll(async () => {
  userA = await signedIn('saved-names-a');
  userB = await signedIn('saved-names-b');
  await addGarment(userA.client, tee, 't_shirt');
  await addGarment(userA.client, jeans, 'jeans');
  await addGarment(userA.client, shoes, 'sneakers');
});

afterAll(async () => {
  for (const id of createdUserIds) await deleteUser(id);
});

test('a name and an occasion are saved, kept by Save changes, and renamed by the owner only', async () => {
  expect(await saveOutfit([tee, jeans], 80, { name: 'Friday dinner', occasion: 'going_out' }, userA.client)).toEqual({ ok: true });
  const [saved] = await listSavedOutfits(userA.client);
  if (saved === undefined) throw new Error('no saved outfit');
  expect(saved).toEqual(expect.objectContaining({ name: 'Friday dinner', occasion: 'going_out', score: 80 }));

  expect(await updateSavedOutfit(saved.id, [jeans, shoes], 70, { name: null, occasion: null }, userA.client)).toEqual({ ok: true });
  expect((await listSavedOutfits(userA.client))[0]).toEqual(expect.objectContaining({ id: saved.id, name: 'Friday dinner', occasion: 'going_out', score: 70 }));

  expect(await renameSavedOutfit(saved.id, { name: 'Monday office', occasion: 'office' }, userA.client)).toEqual({ ok: true });
  expect((await listSavedOutfits(userA.client))[0]).toEqual(expect.objectContaining({ name: 'Monday office', occasion: 'office' }));

  expect(await renameSavedOutfit(saved.id, { name: 'Mine now', occasion: null }, userB.client)).toEqual({ ok: false, error: 'unknown' });
  expect((await listSavedOutfits(userA.client))[0]?.name).toBe('Monday office');

  const tooLong = await renameSavedOutfit(saved.id, { name: 'n'.repeat(41), occasion: null }, userA.client);
  expect(tooLong.ok).toBe(false);
});
