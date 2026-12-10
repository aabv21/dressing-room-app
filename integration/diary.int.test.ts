// integration/diary.int.test.ts
//
// The diary, Build and the garment detail through supabase-js, the way the app reaches them: a past
// day before the last wash (in the user's time zone) leaves the laundry count alone, a wear's outfit photo is stored under the
// user's folder and goes with the wear, the garment history reads count and list the right wears,
// "Save changes" keeps a saved outfit's id, brand and notes keep their limits, and no wear is dated in
// the future. A second user can't reach any of it.

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import { garmentWearSummary } from '../src/closet/garmentWears';
import { updateGarment } from '../src/closet/garmentRepository';
import { saveProfile } from '../src/profile/profileRepository';
import type { Database } from '../src/lib/database.types';
import { logWear, saveOutfit, updateSavedOutfit } from '../src/outfits/outfitRepository';
import { listSavedOutfits } from '../src/outfits/savedOutfits';
import { attachWearPhotoBytes, deleteWear, listWears, removeWearPhoto, wearPhotoPath } from '../src/stats/wearsRepository';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, serviceClient, uniqueEmail } from './helpers';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;

const NO_DETAILS = { name: null, occasion: null };
const PASSWORD = 'Password123!';
const DAY_MS = 24 * 60 * 60 * 1000;
// A fixed path next to this file, never user input.
const PHOTO = new Uint8Array(readFileSync(new URL('fixtures/garment.webp', import.meta.url)));

const createdUserIds: string[] = [];
let userA: { id: string; client: Client };
let userB: { id: string; client: Client };
const tee = randomUUID();
const jeans = randomUUID();
const shoes = randomUUID();
const otherTee = randomUUID();
const otherJeans = randomUUID();

/** The UTC day `days` before today, the way the tests date past wears. */
const daysAgo = (days: number): string => new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10);

async function signedIn(label: string): Promise<{ id: string; client: Client }> {
  const email = uniqueEmail(label);
  const id = await createUser(email, PASSWORD);
  createdUserIds.push(id);
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  return { id, client };
}

/** Inserted as the app does (only the id), then categorized, counting for a month, with the service role. */
async function addGarment(client: Client, id: string, category: Database['public']['Enums']['garment_category']): Promise<void> {
  expect((await client.from('garments').insert({ id })).error).toBeNull();
  const update = await serviceClient()
    .from('garments')
    .update({ category, extraction_status: 'done', reviewed_at: new Date().toISOString(), count_from: new Date(Date.now() - 40 * DAY_MS).toISOString(), counted_since: daysAgo(40) })
    .eq('id', id);
  expect(update.error).toBeNull();
}

async function objectsUnder(prefix: string): Promise<string[]> {
  const { data, error } = await serviceClient().storage.from('garments').list(prefix, { limit: 100 });
  expect(error).toBeNull();
  return (data ?? []).map((entry) => `${prefix}/${entry.name}`).sort();
}

async function logged(garmentIds: string[], wornOn: string): Promise<string> {
  const wearId = randomUUID();
  expect(await logWear({ wearId, garmentIds, wornOn, occasion: null, score: null }, userA.client)).toEqual({ ok: true });
  return wearId;
}

beforeAll(async () => {
  userA = await signedIn('diary-a');
  userB = await signedIn('diary-b');
  await addGarment(userA.client, tee, 't_shirt');
  await addGarment(userA.client, jeans, 'jeans');
  await addGarment(userA.client, shoes, 'sneakers');
  await addGarment(userB.client, otherTee, 't_shirt');
  await addGarment(userB.client, otherJeans, 'jeans');
});

afterAll(async () => {
  try {
    const leftover = await objectsUnder(`${userA.id}/wears`);
    for (const folder of leftover) {
      const files = await objectsUnder(folder);
      if (files.length > 0) await serviceClient().storage.from('garments').remove(files);
    }
  } finally {
    for (const id of createdUserIds) await deleteUser(id);
  }
});

test('a past day before the last wash adds a wear but nothing toward the laundry', async () => {
  expect(await updateGarment(tee, { status: 'laundry' }, userA.client)).toEqual({ ok: true });
  expect(await updateGarment(tee, { status: 'available' }, userA.client)).toEqual({ ok: true });

  await logged([tee, jeans], daysAgo(5));

  const { data } = await serviceClient().from('garments').select('id, wear_count, wears_since_wash, status').in('id', [tee, jeans]).order('id');
  expect(data?.find((row) => row.id === tee)).toEqual(expect.objectContaining({ wear_count: 1, wears_since_wash: 0, status: 'available' }));
  expect(data?.find((row) => row.id === jeans)).toEqual(expect.objectContaining({ wear_count: 1, wears_since_wash: 1 }));
});

test("a wash is stored as the day it is in the user's own time zone, and an unknown zone is refused", async () => {
  // UTC+14, at least a day ahead of the UTC-12 day used with no zone stored.
  expect(await saveProfile(userA.id, { timezone: 'Pacific/Kiritimati' }, userA.client)).toEqual({ ok: true });
  expect(await saveProfile(userA.id, { timezone: 'Europe/Atlantis' }, userA.client)).toEqual({ ok: false, error: 'profile.error.invalid' });

  expect(await updateGarment(shoes, { status: 'laundry' }, userA.client)).toEqual({ ok: true });
  expect(await updateGarment(shoes, { status: 'available' }, userA.client)).toEqual({ ok: true });

  const { data } = await userA.client.from('garments').select('counted_since, washed_at').eq('id', shoes).single();
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Kiritimati' }).format(new Date(data?.washed_at ?? 0));
  expect(data?.counted_since).toBe(local);
});

test('a wear two days ahead of today is refused as invalid', async () => {
  const ahead = new Date(Date.now() + 2 * DAY_MS).toISOString().slice(0, 10);

  expect(await logWear({ wearId: randomUUID(), garmentIds: [tee, jeans], wornOn: ahead, occasion: null, score: null }, userA.client)).toEqual({
    ok: false,
    error: 'invalid',
  });
});

test("a wear's outfit photo is stored under the user's folder, readable only by them, and goes with the wear", async () => {
  const wearId = await logged([jeans, shoes], daysAgo(0));

  const attached = await attachWearPhotoBytes(userA.id, wearId, { full: PHOTO, thumb: PHOTO }, userA.client);

  expect(attached).toEqual({ ok: true, photoAt: expect.any(String) as unknown });
  expect(await objectsUnder(`${userA.id}/wears/${wearId}`)).toEqual([wearPhotoPath(userA.id, wearId, 'full'), wearPhotoPath(userA.id, wearId, 'thumb')]);
  const listed = await listWears(daysAgo(0), daysAgo(0), userA.client);
  expect(listed.find((wear) => wear.id === wearId)?.photoAt).toBe(attached.ok ? attached.photoAt : 'missing');

  // B can neither read the photo nor point A's wear anywhere.
  const download = await userB.client.storage.from('garments').download(wearPhotoPath(userA.id, wearId, 'full'));
  expect(download.data).toBeNull();
  const foreign = await userB.client.from('wears').update({ photo_updated_at: null }).eq('id', wearId).select('id');
  expect(foreign.data).toEqual([]);

  expect(await deleteWear(userA.id, wearId, userA.client)).toEqual({ ok: true });
  expect(await objectsUnder(`${userA.id}/wears/${wearId}`)).toEqual([]);
  expect((await serviceClient().from('wears').select('id').eq('id', wearId)).data).toEqual([]);
});

test('a photo for an entry deleted meanwhile (on another phone) leaves nothing in storage', async () => {
  const wearId = await logged([jeans, shoes], daysAgo(0));
  expect(await deleteWear(userA.id, wearId, userA.client)).toEqual({ ok: true });

  expect(await attachWearPhotoBytes(userA.id, wearId, { full: PHOTO, thumb: PHOTO }, userA.client)).toEqual({ ok: false, error: 'unknown' });

  expect(await objectsUnder(`${userA.id}/wears/${wearId}`)).toEqual([]);
});

test('removing a photo deletes both files and clears the wear, which stays', async () => {
  const wearId = await logged([jeans, shoes], daysAgo(1));
  expect((await attachWearPhotoBytes(userA.id, wearId, { full: PHOTO, thumb: PHOTO }, userA.client)).ok).toBe(true);

  expect(await removeWearPhoto(userA.id, wearId, userA.client)).toEqual({ ok: true });

  expect(await objectsUnder(`${userA.id}/wears/${wearId}`)).toEqual([]);
  expect((await serviceClient().from('wears').select('photo_updated_at').eq('id', wearId).single()).data).toEqual({ photo_updated_at: null });
});

test('the garment history counts every wear since the month start and lists ten distinct days, newest first', async () => {
  for (let day = 1; day <= 14; day += 1) await logged([shoes, tee], daysAgo(day));
  // A second outfit on the most recent day: one more wear, the same day.
  await logged([shoes, jeans], daysAgo(1));

  const summary = await garmentWearSummary(shoes, daysAgo(20), userA.client);

  // The two wears of the photo tests (today, removed one; yesterday's, kept) count too.
  expect(summary.thisMonth).toBe(16);
  expect(summary.days).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(daysAgo));
  expect((await garmentWearSummary(shoes, daysAgo(7), userA.client)).thisMonth).toBe(9);
  expect(await garmentWearSummary(shoes, daysAgo(20), userB.client)).toEqual({ days: [], thisMonth: 0 });
});

test('saving changes to a saved outfit keeps its id and place, and B cannot', async () => {
  expect(await saveOutfit([tee, jeans], 70, NO_DETAILS, userA.client)).toEqual({ ok: true });
  const [saved] = await listSavedOutfits(userA.client);
  if (saved === undefined) throw new Error('no saved outfit');

  expect(await updateSavedOutfit(saved.id, [jeans, shoes], 66, NO_DETAILS, userA.client)).toEqual({ ok: true });

  const [changed, ...rest] = await listSavedOutfits(userA.client);
  expect(rest).toEqual([]);
  expect(changed).toEqual({
    id: saved.id,
    savedAt: saved.savedAt,
    score: 66,
    garmentIds: expect.arrayContaining([jeans, shoes]) as unknown,
    name: null,
    occasion: null,
  });
  expect(changed?.garmentIds).toHaveLength(2);
  expect(await updateSavedOutfit(saved.id, [otherTee, otherJeans], null, NO_DETAILS, userB.client)).toEqual({ ok: false, error: 'invalid' });
  expect((await listSavedOutfits(userA.client))[0]?.garmentIds).toEqual(expect.arrayContaining([jeans, shoes]));
});

test('brand, size and notes save within their limits; over them is invalid', async () => {
  expect(await updateGarment(tee, { brand: 'Zara', size: 'M', notes: 'Gift from my grandmother' }, userA.client)).toEqual({ ok: true });
  expect(await updateGarment(tee, { brand: 'x'.repeat(61) }, userA.client)).toEqual({ ok: false, error: 'invalid' });

  const { data } = await userA.client.from('garments').select('brand, size, notes').eq('id', tee).single();
  expect(data).toEqual({ brand: 'Zara', size: 'M', notes: 'Gift from my grandmother' });
  expect(await updateGarment(tee, { notes: 'mine now' }, userB.client)).toEqual({ ok: false, error: 'unknown' });
});
