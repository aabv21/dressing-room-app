// integration/household.int.test.ts
//
// Household mode end to end through supabase-js, as the app reaches it: create, invite, join (the code typed
// loosely), the hourly limit, single use and expiry; shared garments and their photos readable by a member and
// by no one else; borrowing and giving back; leaving and the owner's remove; and delete-account handing the
// household on. Needs the stack with the Edge Runtime (docs/testing.md#integration).

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import { listGarments } from '../src/closet/garmentRepository';
import { fetchHousehold, listFamilyGarments } from '../src/household/householdRepository';
import type { Database } from '../src/lib/database.types';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, serviceClient, uniqueEmail } from './helpers';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;
type Member = { id: string; client: Client };

const PASSWORD = 'Password123!';
const FUNCTION_TIMEOUT_MS = 60_000;
// A fixed path next to this file, never user input.
const PHOTO = readFileSync(new URL('fixtures/garment.webp', import.meta.url));

const users: string[] = [];
const uploaded: string[] = [];

async function member(label: string): Promise<Member> {
  const email = uniqueEmail(`household-${label}`);
  const id = await createUser(email, PASSWORD);
  users.push(id);
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  return { id, client };
}

async function garment(owner: Member, visibility: 'private' | 'household'): Promise<string> {
  const id = randomUUID();
  expect((await owner.client.from('garments').insert({ id })).error).toBeNull();
  const update = await owner.client.from('garments').update({ category: 't_shirt', visibility }).eq('id', id).select('id');
  expect(update.data).toEqual([{ id }]);
  for (const kind of ['full', 'thumb']) {
    const path = `${owner.id}/${id}/${kind}.webp`;
    expect((await owner.client.storage.from('garments').upload(path, PHOTO, { contentType: 'image/webp' })).error).toBeNull();
    uploaded.push(path);
  }
  return id;
}

async function rpcText(client: Client, name: 'create_household' | 'join_household' | 'leave_household' | 'remove_member' | 'lend_garment' | 'return_garment', args: Record<string, string>): Promise<unknown> {
  const { data, error } = await client.rpc(name as never, args as never);
  expect(error).toBeNull();
  return data;
}

async function invite(owner: Member): Promise<string> {
  const { data, error } = await owner.client.rpc('create_household_invite');
  expect(error).toBeNull();
  const code = (data as { code?: unknown } | null)?.code;
  expect(typeof code).toBe('string');
  return code as string;
}

const status = async (garmentId: string) =>
  (await serviceClient().from('garments').select('status, lent_to').eq('id', garmentId).single()).data;
const visibility = async (garmentId: string) =>
  (await serviceClient().from('garments').select('visibility').eq('id', garmentId).single()).data?.visibility;

async function share(owner: Member, garmentId: string): Promise<void> {
  expect((await owner.client.from('garments').update({ visibility: 'household' }).eq('id', garmentId).select('id')).data).toEqual([{ id: garmentId }]);
}

let ana: Member;
let bea: Member;
let cata: Member;
let anaShared: string;
let anaPrivate: string;
let beaShared: string;

beforeAll(async () => {
  [ana, bea, cata] = await Promise.all([member('ana'), member('bea'), member('cata')]);
  anaShared = await garment(ana, 'household');
  anaPrivate = await garment(ana, 'private');
  beaShared = await garment(bea, 'household');
}, FUNCTION_TIMEOUT_MS);

afterAll(async () => {
  try {
    await serviceClient().storage.from('garments').remove(uploaded);
  } finally {
    await Promise.all(users.map((id) => deleteUser(id)));
  }
});

test('Ana creates a household and Bea joins with the code typed in lower case with a dash; both see both names', async () => {
  expect(await rpcText(ana.client, 'create_household', { p_name: 'Home', p_display_name: 'Ana' })).toBe('created');
  const code = await invite(ana);
  expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);

  const typed = `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase();
  expect(await rpcText(bea.client, 'join_household', { p_code: typed, p_display_name: 'Bea' })).toBe('joined');

  for (const { client } of [ana, bea]) {
    const overview = (await client.rpc('household_overview')).data as { name: string; members: { display_name: string }[] };
    expect(overview.name).toBe('Home');
    expect(overview.members.map((m) => m.display_name)).toEqual(['Ana', 'Bea']);
  }
  expect((await cata.client.rpc('household_overview')).data).toBeNull();
  // A used code works once.
  expect(await rpcText(cata.client, 'join_household', { p_code: code, p_display_name: 'Cata' })).toBe('invalid_code');
}, FUNCTION_TIMEOUT_MS);

test('no client reads the household tables directly', async () => {
  for (const table of ['households', 'household_members', 'household_invites', 'household_join_attempts'] as const) {
    const { error } = await bea.client.from(table).select('*');
    expect(error?.code).toBe('42501');
  }
});

test('an expired code is refused, and the 11th try in an hour too, even with a valid code', async () => {
  const expired = await invite(ana);
  const moved = await serviceClient()
    .from('household_invites')
    .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
    .eq('code_hash', `\\x${await sha256Hex(expired)}`)
    .select('id');
  expect(moved.data).toHaveLength(1);
  expect(await rpcText(cata.client, 'join_household', { p_code: expired, p_display_name: 'Cata' })).toBe('invalid_code');

  const valid = await invite(ana);
  for (let n = 0; n < 8; n += 1) {
    expect(await rpcText(cata.client, 'join_household', { p_code: 'ZZZZZZZZ', p_display_name: 'Cata' })).toBe('invalid_code');
  }
  // Cata has tried 10 times this hour (the used code, the expired one and eight wrong ones).
  expect(await rpcText(cata.client, 'join_household', { p_code: valid, p_display_name: 'Cata' })).toBe('rate_limited');
  const { data: open } = await serviceClient().from('household_invites').select('used_at').eq('code_hash', `\\x${await sha256Hex(valid)}`);
  expect(open).toEqual([{ used_at: null }]);
}, FUNCTION_TIMEOUT_MS);

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Buffer.from(digest).toString('hex');
}

test('Bea reads Ana’s shared garment and its photo; not the private one; Cata neither', async () => {
  const { data: seen } = await bea.client.from('garments').select('id').eq('user_id', ana.id);
  expect(seen).toEqual([{ id: anaShared }]);
  expect((await bea.client.storage.from('garments').download(`${ana.id}/${anaShared}/thumb.webp`)).error).toBeNull();
  expect((await bea.client.storage.from('garments').download(`${ana.id}/${anaPrivate}/full.webp`)).error).not.toBeNull();
  const signed = await bea.client.storage.from('garments').createSignedUrls([`${ana.id}/${anaShared}/thumb.webp`, `${ana.id}/${anaPrivate}/thumb.webp`], 60);
  expect(signed.data?.map((entry) => entry.error === null)).toEqual([true, false]);

  expect((await cata.client.from('garments').select('id').eq('user_id', ana.id)).data).toEqual([]);
  expect((await cata.client.storage.from('garments').download(`${ana.id}/${anaShared}/thumb.webp`)).error).not.toBeNull();
}, FUNCTION_TIMEOUT_MS);

test('a member’s own closet read stays their own: the app’s list never carries a sibling’s shared piece', async () => {
  const listed = await listGarments(bea.id, bea.client);
  expect(listed.map((g) => g.id)).toEqual([beaShared]);
});

test('the app’s repository reads the household and the Family list: Ana’s shared piece, never the private one', async () => {
  const household = await fetchHousehold(bea.client);
  expect(household?.members.map((m) => m.displayName)).toEqual(['Ana', 'Bea']);
  const family = await listFamilyGarments([ana.id], bea.client);
  expect(family.map((g) => g.id)).toEqual([anaShared]);
  expect(family[0]).not.toHaveProperty('notes');
  // Asking for a stranger's pieces answers nothing: RLS is the gate, not the list of ids.
  expect(await listFamilyGarments([cata.id], bea.client)).toEqual([]);
});

test('Bea can neither edit nor delete Ana’s shared garment', async () => {
  expect((await bea.client.from('garments').update({ status: 'laundry' }).eq('id', anaShared).select('id')).data).toEqual([]);
  expect((await bea.client.from('garments').update({ visibility: 'private' }).eq('id', anaShared).select('id')).data).toEqual([]);
  expect((await bea.client.from('garments').delete().eq('id', anaShared).select('id')).data).toEqual([]);
  expect((await bea.client.storage.from('garments').remove([`${ana.id}/${anaShared}/thumb.webp`])).data).toEqual([]);
  expect(await status(anaShared)).toEqual({ status: 'available', lent_to: null });
});

test('borrowing: Bea borrows, Ana sees who has it, Bea gives it back; Ana’s Available also returns it', async () => {
  expect(await rpcText(bea.client, 'lend_garment', { p_garment_id: anaPrivate })).toBe('not_found');
  expect(await rpcText(bea.client, 'lend_garment', { p_garment_id: anaShared })).toBe('lent');
  expect(await status(anaShared)).toEqual({ status: 'lent', lent_to: bea.id });
  expect((await ana.client.from('garments').select('lent_to').eq('id', anaShared).single()).data).toEqual({ lent_to: bea.id });
  expect(await rpcText(cata.client, 'return_garment', { p_garment_id: anaShared })).toBe('not_found');
  expect(await rpcText(bea.client, 'return_garment', { p_garment_id: anaShared })).toBe('returned');
  expect(await status(anaShared)).toEqual({ status: 'available', lent_to: null });

  expect(await rpcText(bea.client, 'lend_garment', { p_garment_id: anaShared })).toBe('lent');
  expect((await ana.client.from('garments').update({ status: 'available' }).eq('id', anaShared).select('id')).error).toBeNull();
  expect(await status(anaShared)).toEqual({ status: 'available', lent_to: null });
});

test('leaving: what Bea borrowed comes back, Ana’s pieces disappear from her view, and Bea’s shared piece goes back to private', async () => {
  expect(await rpcText(bea.client, 'lend_garment', { p_garment_id: anaShared })).toBe('lent');
  expect(await rpcText(bea.client, 'leave_household', {})).toBe('left');
  expect(await status(anaShared)).toEqual({ status: 'available', lent_to: null });
  expect((await bea.client.from('garments').select('id').eq('user_id', ana.id)).data).toEqual([]);
  expect((await bea.client.storage.from('garments').download(`${ana.id}/${anaShared}/thumb.webp`)).error).not.toBeNull();
  expect(await visibility(beaShared)).toBe('private');
  expect((await ana.client.storage.from('garments').download(`${bea.id}/${beaShared}/thumb.webp`)).error).not.toBeNull();
});

test('only the owner removes a member; the removed member’s pieces go private and a code made before no longer works', async () => {
  expect(await rpcText(bea.client, 'join_household', { p_code: await invite(ana), p_display_name: 'Bea' })).toBe('joined');
  // Joining again shares nothing until Bea chooses to.
  expect((await ana.client.from('garments').select('id').eq('user_id', bea.id)).data).toEqual([]);
  await share(bea, beaShared);
  const unused = await invite(ana);
  expect(await rpcText(bea.client, 'remove_member', { p_user_id: ana.id })).toBe('not_owner');
  expect(await rpcText(ana.client, 'remove_member', { p_user_id: bea.id })).toBe('removed');
  expect((await bea.client.rpc('household_overview')).data).toBeNull();
  expect(await visibility(beaShared)).toBe('private');
  expect(await rpcText(bea.client, 'join_household', { p_code: unused, p_display_name: 'Bea' })).toBe('invalid_code');
}, FUNCTION_TIMEOUT_MS);

test('delete-account hands the household to the oldest member and gives back what the deleted owner had borrowed', async () => {
  expect(await rpcText(bea.client, 'join_household', { p_code: await invite(ana), p_display_name: 'Bea' })).toBe('joined');
  await share(bea, beaShared);
  expect(await rpcText(ana.client, 'lend_garment', { p_garment_id: beaShared })).toBe('lent');

  expect((await ana.client.functions.invoke<unknown>('delete-account', { body: {} })).response?.status).toBe(200);

  const overview = (await bea.client.rpc('household_overview')).data as { role: string; members: { user_id: string }[] };
  expect(overview.role).toBe('owner');
  expect(overview.members.map((m) => m.user_id)).toEqual([bea.id]);
  expect(await status(beaShared)).toEqual({ status: 'available', lent_to: null });
}, FUNCTION_TIMEOUT_MS);

test('deleting the last member dissolves the household', async () => {
  const household = ((await bea.client.rpc('household_overview')).data as { id: string }).id;

  expect((await bea.client.functions.invoke<unknown>('delete-account', { body: {} })).response?.status).toBe(200);

  expect((await serviceClient().from('households').select('id').eq('id', household)).data).toEqual([]);
}, FUNCTION_TIMEOUT_MS);
