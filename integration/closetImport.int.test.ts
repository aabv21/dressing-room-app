// integration/closetImport.int.test.ts
//
// Export one account's closet into a ZIP and import it into others on the local stack: new ids, source
// ids, no reading asked, counts rebuilt by the triggers, photos under the new ids, a re-import that adds
// nothing, and an import cut off by the network that resumes without duplicates.

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { exportData, type DataExport } from '../src/account/accountClient';
import { MANIFEST_NAME } from '../src/account/archiveManifest';
import { runImport, type ImportDeps, type ImportState } from '../src/account/closetImport';
import { writeExportArchive } from '../src/account/exportArchive';
import { parseManifest, type ImportPlan } from '../src/account/importManifest';
import { supabaseImportStore } from '../src/account/importStore';
import { type Archive, openArchive } from '../src/account/zipReader';
import { ZipWriter } from '../src/account/zipWriter';
import { signInWithEmail } from '../src/auth/emailAuth';
import { uploadGarmentPhotoBytes } from '../src/closet/garmentRepository';
import type { Database, TablesInsert } from '../src/lib/database.types';
import { attachWearPhotoBytes } from '../src/stats/wearsRepository';
import { saveWishlistItemBytes } from '../src/wishlist/wishlistRepository';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, serviceClient, uniqueEmail } from './helpers';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;
type User = { id: string; client: Client };

const PASSWORD = 'Password123!';
const PHOTO = new Uint8Array(readFileSync(new URL('fixtures/garment.webp', import.meta.url)));
const utcDay = (offset: number): string => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const users: string[] = [];

async function signedInUser(label: string, fetchFn?: typeof fetch): Promise<User> {
  const email = uniqueEmail(label);
  const id = await createUser(email, PASSWORD);
  users.push(id);
  const client =
    fetchFn === undefined
      ? anonClient()
      : createClient<Database>(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '', process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '', {
          auth: { autoRefreshToken: false, persistSession: false },
          global: { fetch: fetchFn },
        });
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  return { id, client };
}

let source: User;
const garmentIds = [randomUUID(), randomUUID(), randomUUID()];
let archive: Archive;
let plan: ImportPlan;
let exported: DataExport;

/** The source closet: what each table the import writes holds, written the app's own way where it has one. */
async function seed(owner: User): Promise<void> {
  const [g1, g2, g3] = garmentIds as [string, string, string];
  // One insert each: a bulk insert would send null for the columns another row leaves out.
  const rows: TablesInsert<'garments'>[] = [
    { id: g1, user_id: owner.id, category: 't_shirt', colors: ['white'], seasons: ['summer'], formality: 2, reviewed_at: new Date().toISOString() },
    { id: g2, user_id: owner.id, category: 'jeans', colors: ['navy'], price: 129900, currency: 'COP', brand: 'Acme', size: 'M', notes: 'Wide leg' },
    { id: g3, user_id: owner.id, extraction_status: 'failed', status: 'donated', sold: true },
  ];
  for (const row of rows) {
    const { error } = await serviceClient().from('garments').insert(row);
    if (error !== null) throw error;
  }
  await uploadGarmentPhotoBytes(owner.id, g1, 'full', PHOTO, owner.client);
  await uploadGarmentPhotoBytes(owner.id, g1, 'thumb', PHOTO, owner.client);
  await uploadGarmentPhotoBytes(owner.id, g2, 'full', PHOTO, owner.client);
  const saved = await owner.client.rpc('save_outfit', { p_garment_ids: [g1, g2], p_name: 'Fridays', p_occasion: 'office' });
  if (saved.error !== null) throw saved.error;
  const wearId = randomUUID();
  const worn = await owner.client.rpc('log_wear', { p_wear_id: wearId, p_garment_ids: [g1, g2], p_worn_on: utcDay(-3) });
  if (worn.error !== null) throw worn.error;
  expect((await attachWearPhotoBytes(owner.id, wearId, { full: PHOTO, thumb: PHOTO }, owner.client)).ok).toBe(true);
  const planned = await owner.client.rpc('plan_outfit', { p_planned_on: utcDay(1), p_garment_ids: [g1, g2] });
  if (planned.error !== null) throw planned.error;
  const trip = await owner.client.from('saved_trips').insert({
    city: 'Lisbon',
    start_on: utcDay(20),
    end_on: utcDay(21),
    result: { kind: 'ok', city: 'Lisbon', days: [{ date: utcDay(20), weather: null, garmentIds: [g1, g2] }], packing: [{ slot: 'top', items: [{ garmentId: g1, days: 1 }] }] },
  });
  if (trip.error !== null) throw trip.error;
  const wished = await saveWishlistItemBytes(
    owner.id,
    randomUUID(),
    {
      attributes: { category: 'blazer', colors: ['black'], pattern: 'solid', material: 'wool', formality: 4, seasons: ['winter'], warmth: 2, fit: 'fitted', occasions: ['office'] },
      verdict: 'think',
      duplicateIds: [g2],
      newOutfits: 4,
      price: 89.9,
      currency: 'EUR',
      brand: 'Acme',
      note: 'Wait for the sale',
    },
    { full: PHOTO, thumb: PHOTO },
    owner.client,
  );
  expect(wished).toEqual({ ok: true });
  const dismissed = await owner.client.from('dismissed_outfits').insert({ outfit_key: [g1, g3].sort().join(',') });
  if (dismissed.error !== null) throw dismissed.error;
}

/** The app's export, with each photo read back through the owner's own client by its storage path. */
async function zipOf(owner: User, data: DataExport): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = new ZipWriter({ write: (bytes) => Promise.resolve(void chunks.push(bytes.slice())) }, new Date());
  await writeExportArchive(data, {
    writer,
    // Local signed URLs name the internal gateway (docs/database.md), so the path is what's used here.
    download: async (url) => {
      const path = decodeURIComponent(new URL(url).pathname.replace(/^.*\/object\/sign\/garments\//, ''));
      const { data: blob, error } = await owner.client.storage.from('garments').download(path);
      if (error !== null) throw error;
      return new Uint8Array(await blob.arrayBuffer());
    },
  });
  const zip = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    zip.set(chunk, at);
    at += chunk.length;
  }
  return zip;
}

/** A run's dependencies against `user`, with the upload queue's work (the uploads) done at once. */
function depsFor(user: User, saved: { state: ImportState | null }, client: Client = user.client): ImportDeps {
  return {
    store: supabaseImportStore(client, user.id),
    userId: user.id,
    today: utcDay(0),
    newId: randomUUID,
    readPhoto: async (entry) => {
      const bytes = await archive.read(entry);
      return bytes === null ? null : new Uint8Array(bytes);
    },
    queueGarmentPhoto: async (garmentId, pair) => {
      await uploadGarmentPhotoBytes(user.id, garmentId, 'full', pair.full, user.client);
      await uploadGarmentPhotoBytes(user.id, garmentId, 'thumb', pair.thumb, user.client);
    },
    loadState: () => saved.state,
    saveState: (state) => {
      saved.state = JSON.parse(JSON.stringify(state)) as ImportState;
    },
    clearState: () => {
      saved.state = null;
    },
  };
}

async function counts(client: Client): Promise<Record<string, number>> {
  const tables = ['garments', 'outfits', 'outfit_items', 'wears', 'planned_outfits', 'saved_trips', 'wishlist_items', 'dismissed_outfits'] as const;
  const entries = await Promise.all(
    tables.map(async (table) => {
      const { count, error } = await client.from(table).select('*', { count: 'exact', head: true });
      if (error !== null) throw error;
      return [table, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(entries);
}

const EXPECTED_COUNTS = { garments: 3, outfits: 2, outfit_items: 4, wears: 1, planned_outfits: 1, saved_trips: 1, wishlist_items: 1, dismissed_outfits: 1 };

beforeAll(async () => {
  source = await signedInUser('import-source');
  await seed(source);
  const result = await exportData(source.client);
  if (!result.ok) throw new Error(result.error);
  exported = result.result;
  const zip = await zipOf(source, exported);
  const opened = await openArchive({ size: zip.length, read: (offset, length) => Promise.resolve(zip.slice(offset, offset + length)) });
  if (!opened.ok) throw new Error(opened.error);
  archive = opened.archive;
  const manifest = JSON.parse(new TextDecoder().decode((await archive.read(MANIFEST_NAME)) ?? new Uint8Array())) as unknown;
  const parsed = parseManifest(manifest, new Set(archive.entries.keys()));
  if (!parsed.ok) throw new Error(parsed.error);
  plan = parsed.plan;
}, 60_000);

afterAll(async () => {
  for (const id of users) await deleteUser(id);
});

describe('closet import', () => {
  let target: User;
  const saved: { state: ImportState | null } = { state: null };

  beforeAll(async () => {
    target = await signedInUser('import-target');
  });

  test('the export round-trips through the ZIP with every row and photo', () => {
    expect(plan.invalid).toBe(0);
    expect(plan.garments).toHaveLength(3);
    expect(plan.garments.filter((garment) => garment.photo.full).map((garment) => garment.id).sort()).toEqual([garmentIds[0], garmentIds[1]].sort());
    expect(plan.wears[0]?.photo).toEqual({ full: true, thumb: true });
    expect(plan.wishlist[0]?.photo).toEqual({ full: true, thumb: true });
  });

  test('rebuilds the closet under new ids, with source ids and no reading asked', async () => {
    const result = await runImport(plan, 'file-1', depsFor(target, saved));

    expect(result).toEqual({ ok: true, report: { added: { garments: 3, outfits: 1, wears: 1, plans: 1, trips: 1, wishlist: 1 }, alreadyThere: 0, skipped: 0 } });
    expect(saved.state).toBeNull();
    expect(await counts(target.client)).toEqual(EXPECTED_COUNTS);
    const { data: garments } = await target.client.from('garments').select('id, source_id, extraction_status, category, wear_count, status, sold, brand, size');
    expect(garments?.map((row) => row.source_id).sort()).toEqual([...garmentIds].sort());
    for (const row of garments ?? []) {
      expect(garmentIds).not.toContain(row.id);
      expect(row.extraction_status).toBe(row.category === null ? 'failed' : 'done');
    }
    const byOld = new Map((garments ?? []).map((row) => [row.source_id, row]));
    expect(byOld.get(garmentIds[0] ?? '')?.wear_count).toBe(1);
    expect(byOld.get(garmentIds[1] ?? '')).toMatchObject({ wear_count: 1, brand: 'Acme', size: 'M' });
    expect(byOld.get(garmentIds[2] ?? '')).toMatchObject({ status: 'donated', sold: true, wear_count: 0 });
  });

  test('puts the photos under the new ids and remaps every garment reference', async () => {
    const newIds = new Set(((await target.client.from('garments').select('id')).data ?? []).map((row) => row.id));
    const { data: wears } = await target.client.from('wears').select('id, photo_updated_at');
    const wear = wears?.[0];
    expect(wear?.photo_updated_at).not.toBeNull();
    expect((await target.client.storage.from('garments').download(`${target.id}/wears/${wear?.id ?? ''}/full.webp`)).error).toBeNull();
    const { data: items } = await target.client.from('wishlist_items').select('id, duplicate_ids');
    expect((await target.client.storage.from('garments').download(`${target.id}/wishlist/${items?.[0]?.id ?? ''}/thumb.webp`)).error).toBeNull();
    expect(items?.[0]?.duplicate_ids.every((id) => newIds.has(id))).toBe(true);
    const { data: second } = await target.client.from('garments').select('id').eq('source_id', garmentIds[1] ?? '');
    // That garment had only a full-size photo; it stands in for the thumbnail too.
    expect((await target.client.storage.from('garments').download(`${target.id}/${second?.[0]?.id ?? ''}/thumb.webp`)).error).toBeNull();
    const { data: trips } = await target.client.from('saved_trips').select('result');
    const ids = JSON.stringify(trips?.[0]?.result).match(/[0-9a-f-]{36}/g) ?? [];
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => newIds.has(id))).toBe(true);
    const { data: dismissed } = await target.client.from('dismissed_outfits').select('outfit_key');
    expect(dismissed?.[0]?.outfit_key.split(',').every((id) => newIds.has(id))).toBe(true);
  });

  test('the same file again adds nothing', async () => {
    const result = await runImport(plan, 'file-1', depsFor(target, { state: null }));

    expect(result).toEqual({ ok: true, report: { added: { garments: 0, outfits: 0, wears: 0, plans: 0, trips: 0, wishlist: 0 }, alreadyThere: 8, skipped: 0 } });
    expect(await counts(target.client)).toEqual(EXPECTED_COUNTS);
  });

  test("a newer export's wear of an outfit already here goes in once, beside the one already there", async () => {
    const wear = plan.wears[0];
    if (wear === undefined) throw new Error('no wear');
    const newer = { ...plan, wears: [...plan.wears, { ...wear, id: randomUUID(), wornOn: utcDay(-2), photo: { full: false, thumb: false } }] };

    const result = await runImport(newer, 'file-2', depsFor(target, { state: null }));
    const again = await runImport(newer, 'file-2', depsFor(target, { state: null }));

    expect(result.ok && result.report.added.wears).toBe(1);
    expect(again.ok && again.report.added.wears).toBe(0);
    const { data } = await target.client.from('wears').select('worn_on').order('worn_on');
    expect(data?.map((row) => row.worn_on)).toEqual([utcDay(-3), utcDay(-2)]);
    const { data: garments } = await target.client.from('garments').select('wear_count').eq('source_id', garmentIds[0] ?? '');
    expect(garments?.[0]?.wear_count).toBe(2);
  });

  test("the importing account's own export, imported back, maps to the original rows (a round trip)", async () => {
    const back = await exportData(target.client);
    if (!back.ok) throw new Error(back.error);
    const zip = await zipOf(target, back.result);
    const opened = await openArchive({ size: zip.length, read: (offset, length) => Promise.resolve(zip.slice(offset, offset + length)) });
    if (!opened.ok) throw new Error(opened.error);
    const manifest = JSON.parse(new TextDecoder().decode((await opened.archive.read(MANIFEST_NAME)) ?? new Uint8Array())) as unknown;
    const parsed = parseManifest(manifest, new Set(opened.archive.entries.keys()));
    if (!parsed.ok) throw new Error(parsed.error);
    const run = { ...depsFor(source, { state: null }), readPhoto: async (entry: string) => {
      const bytes = await opened.archive.read(entry);
      return bytes === null ? null : new Uint8Array(bytes);
    } };

    const result = await runImport(parsed.plan, 'file-3', run);

    expect(result.ok && result.report.added).toMatchObject({ garments: 0, outfits: 0 });
    expect(await counts(source.client)).toMatchObject({ garments: 3, outfits: 2, outfit_items: 4 });
  });

  test('leaves the source account as it was, but for the newer wear the round trip brought back', async () => {
    expect(await counts(source.client)).toEqual({ ...EXPECTED_COUNTS, wears: 2 });
  });
});

describe('an import cut off by the network', () => {
  test('resumes where it stopped, without a duplicate row', async () => {
    let calls = 0;
    // Answers the sign-in and the first ten data requests, then behaves like a phone gone offline.
    const flaky: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (!url.includes('/auth/')) calls += 1;
      return calls > 10 ? Promise.reject(new TypeError('Network request failed')) : fetch(input, init);
    };
    const user = await signedInUser('import-flaky', flaky);
    const saved: { state: ImportState | null } = { state: null };

    expect(await runImport(plan, 'file-1', depsFor(user, saved))).toEqual({ ok: false, error: 'network' });
    calls = -1_000_000;
    const resumed = await runImport(plan, 'file-1', depsFor(user, saved));

    expect(resumed.ok).toBe(true);
    expect(await counts(user.client)).toEqual(EXPECTED_COUNTS);
  });

  test('an answer lost after the diary was written: the re-run sends it again and nothing doubles', async () => {
    let lost = false;
    // The wears' insert reaches the database, but its answer never comes back.
    const losing: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const response = await fetch(input, init);
      if (!lost && init?.method === 'POST' && new URL(url).pathname === '/rest/v1/wears') {
        lost = true;
        throw new TypeError('Network request failed');
      }
      return response;
    };
    const user = await signedInUser('import-lost', losing);
    const saved: { state: ImportState | null } = { state: null };

    expect(await runImport(plan, 'file-1', depsFor(user, saved))).toEqual({ ok: false, error: 'network' });
    expect(lost).toBe(true);
    const resumed = await runImport(plan, 'file-1', depsFor(user, saved));

    expect(resumed.ok).toBe(true);
    expect(await counts(user.client)).toEqual(EXPECTED_COUNTS);
    const { data } = await user.client.from('garments').select('wear_count').eq('source_id', garmentIds[0] ?? '');
    expect(data?.[0]?.wear_count).toBe(1);
  });
});
