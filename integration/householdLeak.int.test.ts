// integration/householdLeak.int.test.ts
//
// The function leak check for household mode: two members of one household, each with a complete closet shared
// with the other, one piece borrowed. RLS lets each read the other's shared garments, so every function that
// reads with the caller's token must still build only on the caller's own: lucky-list, for-you, stylist,
// rate-outfit, trip-plan, buy-check, resale-draft, the weekly summary and the export. Each answer and each
// request to the mock Claude is checked for the other member's garment ids and categories.
//
// Needs the Edge Runtime and the mocks on the host (docs/testing.md#integration).

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import type { Database } from '../src/lib/database.types';
import { ARCHETYPES } from '../supabase/functions/_shared/archetypes.ts';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, serviceClient, uniqueEmail } from './helpers';
import { type MockAnthropic, startMockAnthropic } from './mockAnthropic';
import { dailyForecast, jevAnswers, MILD_FORECAST, type MockServices, startMockServices } from './mockServices';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;
type GarmentUpdate = Database['public']['Tables']['garments']['Update'];
type Member = { id: string; client: Client; garments: Record<string, string> };
type Invoked = { status: number | undefined; body: unknown };

const PASSWORD = 'Password123!';
const FUNCTION_TIMEOUT_MS = 60_000;
const CITY = { city_name: 'Madrid', city_lat: 40.4168, city_lon: -3.7038 };
const LOCATION_KEY = '40.42,-3.70';
const PHOTO = readFileSync(new URL('fixtures/garment.webp', import.meta.url)).toString('base64');

// Two closets with no category in common, so a category in an answer names its owner.
const ANA_CLOSET: Record<string, GarmentUpdate> = {
  tee: { category: 't_shirt', colors: ['white'], formality: 2, warmth: 1, fit: 'regular' },
  jeans: { category: 'jeans', colors: ['navy'], formality: 2, warmth: 2, fit: 'regular' },
  sneakers: { category: 'sneakers', colors: ['white'], formality: 2, warmth: 1, fit: 'regular' },
  // Bea borrows the sneakers; the loafers keep Ana's closet complete.
  loafers: { category: 'loafers', colors: ['black'], formality: 3, warmth: 1, fit: 'regular' },
};
const BEA_CLOSET: Record<string, GarmentUpdate> = {
  dress: { category: 'dress', colors: ['red'], formality: 3, warmth: 1, fit: 'fitted' },
  heels: { category: 'heels', colors: ['black'], formality: 3, warmth: 1, fit: 'regular' },
  blazer: { category: 'blazer', colors: ['black'], formality: 4, warmth: 2, fit: 'fitted' },
};
const CATEGORIES = { ana: ['t_shirt', 'jeans', 'sneakers', 'loafers'], bea: ['dress', 'heels', 'blazer'] };
// A complete outfit of each member's own, for the rating.
const OUTFITS = { ana: ['tee', 'jeans', 'loafers'], bea: ['dress', 'heels'] };

let services: MockServices;
let anthropic: MockAnthropic;
let ana: Member;
let bea: Member;
// The same closets outside any household, for comparing what a closet alone yields.
let anaTwin: Member;
let beaTwin: Member;

const today = (): string => new Date().toISOString().slice(0, 10);
const daysFrom = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function claudeFixture(name: string): unknown {
  const url = new URL(`../supabase/functions/_shared/__tests__/fixtures/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as unknown;
}

const claudeText = (text: string) => ({
  status: 200,
  body: { type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn' },
});

/** A member with `closet`, every piece shared; `createdAt` backdates the pieces (the insert grant allows it, as the import does). */
async function member(label: string, closet: Record<string, GarmentUpdate>, createdAt?: string): Promise<Member> {
  const email = uniqueEmail(`leak-${label}`);
  const id = await createUser(email, PASSWORD);
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  expect((await serviceClient().from('profiles').update({ ...CITY, clothing_type: 'everything' }).eq('user_id', id)).error).toBeNull();
  const garments: Record<string, string> = {};
  for (const [name, attributes] of Object.entries(closet)) {
    const garmentId = randomUUID();
    expect((await client.from('garments').insert({ id: garmentId, ...(createdAt === undefined ? {} : { created_at: createdAt }) })).error).toBeNull();
    const update = await serviceClient()
      .from('garments')
      .update({ ...attributes, pattern: 'solid', seasons: [], status: 'available', visibility: 'household', extraction_status: 'done', uncertain_fields: [], reviewed_at: new Date().toISOString() })
      .eq('id', garmentId);
    expect(update.error).toBeNull();
    Object.assign(garments, { [name]: garmentId });
  }
  return { id, client, garments };
}

async function invoke(client: Client, name: string, body: Record<string, unknown>): Promise<Invoked> {
  const result = await client.functions.invoke<unknown>(name, { body });
  const { response } = result;
  if (result.error === null) return { status: response?.status, body: result.data };
  const failed = response?.clone();
  return { status: failed?.status, body: failed === undefined ? null : ((await failed.json()) as unknown) };
}

/** The other member of the pair. */
const otherOf = (who: Member): Member => (who === ana ? bea : ana);
const categoriesOf = (who: Member): string[] => (who === ana ? CATEGORIES.ana : CATEGORIES.bea);

/** Nothing of `other`'s: none of their garment ids, anywhere in `value`. */
function expectNoneOf(other: Member, value: unknown): void {
  const text = JSON.stringify(value);
  for (const garmentId of Object.values(other.garments)) expect(text).not.toContain(garmentId);
}

/** Every garment id in `ids` is the caller's own. */
function expectOwn(who: Member, ids: readonly string[]): void {
  const own = new Set(Object.values(who.garments));
  for (const garmentId of ids) expect(own.has(garmentId)).toBe(true);
}

beforeAll(async () => {
  services = await startMockServices();
  services.jev((request) => ({ status: 200, body: jevAnswers(request, 0.9) }));
  services.forecast({ status: 200, body: { current: MILD_FORECAST.current, daily: (dailyForecast(today(), 16) as { daily: unknown }).daily } });
  anthropic = await startMockAnthropic();
  await serviceClient().from('weather_cache').delete().eq('location_key', LOCATION_KEY);

  // Ana's pieces are older than six months and never worn, so the weekly summary has something to count.
  ana = await member('ana', ANA_CLOSET, new Date(Date.now() - 200 * 86_400_000).toISOString());
  bea = await member('bea', BEA_CLOSET);
  anaTwin = await member('ana-twin', ANA_CLOSET, new Date(Date.now() - 200 * 86_400_000).toISOString());
  beaTwin = await member('bea-twin', BEA_CLOSET);
  // Like Ana's, the twin's sneakers are out.
  expect((await anaTwin.client.from('garments').update({ status: 'lent' }).eq('id', anaTwin.garments.sneakers ?? '').select('id')).data).toHaveLength(1);

  expect((await ana.client.rpc('create_household', { p_name: 'Home', p_display_name: 'Ana' })).data).toBe('created');
  const code = ((await ana.client.rpc('create_household_invite')).data as { code: string }).code;
  expect((await bea.client.rpc('join_household', { p_code: code, p_display_name: 'Bea' })).data).toBe('joined');
  // Bea borrows Ana's sneakers: still Ana's, never Bea's to build on.
  expect((await bea.client.rpc('lend_garment', { p_garment_id: ana.garments.sneakers ?? '' })).data).toBe('lent');
  // The premise: each sees the other's shared pieces under RLS.
  expect((await bea.client.from('garments').select('id').eq('user_id', ana.id)).data).toHaveLength(Object.keys(ANA_CLOSET).length);
  expect((await ana.client.from('garments').select('id').eq('user_id', bea.id)).data).toHaveLength(Object.keys(BEA_CLOSET).length);
}, FUNCTION_TIMEOUT_MS * 2);

afterAll(async () => {
  try {
    await services.close();
    await anthropic.close();
    await serviceClient().from('weather_cache').delete().eq('location_key', LOCATION_KEY);
  } finally {
    await Promise.all([ana, bea, anaTwin, beaTwin].map((who) => deleteUser(who.id)));
  }
});

describe.each(['ana', 'bea'] as const)('as %s', (name) => {
  const me = (): Member => (name === 'ana' ? ana : bea);

  test('lucky-list suggests only my own pieces', async () => {
    const { status, body } = await invoke(me().client, 'lucky-list', { date: today(), occasion: null });
    expect(status).toBe(200);
    const outfits = (body as { outfits: { garmentIds: string[] }[] }).outfits;
    expect(outfits.length).toBeGreaterThan(0);
    for (const outfit of outfits) expectOwn(me(), outfit.garmentIds);
    expectNoneOf(otherOf(me()), body);
  }, FUNCTION_TIMEOUT_MS);

  test('rate-outfit rates my own outfit, and refuses the other member’s shared pieces', async () => {
    const pieces = new Map(Object.entries(me().garments));
    const own = (name === 'ana' ? OUTFITS.ana : OUTFITS.bea).map((piece) => pieces.get(piece) ?? '');
    const rated = await invoke(me().client, 'rate-outfit', { garment_ids: own, occasion: null, date: today() });
    expect(rated.status).toBe(200);
    expectNoneOf(otherOf(me()), rated.body);

    const theirs = Object.values(otherOf(me()).garments).slice(0, 2);
    const refused = await invoke(me().client, 'rate-outfit', { garment_ids: [...own.slice(0, 1), ...theirs], occasion: null, date: today() });
    expect(refused).toEqual({ status: 404, body: { error: 'garment_not_found' } });
  }, FUNCTION_TIMEOUT_MS);

  test('for-you ranks ideas from my closet alone: the same ideas as a twin outside any household', async () => {
    anthropic.respondWith({
      status: 200,
      body: { type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify({ lines: ARCHETYPES.map(({ id }) => ({ id, text: 'A line' })) }) }], stop_reason: 'end_turn' },
    });
    const before = anthropic.requests().length;
    const { status, body } = await invoke(me().client, 'for-you', { language: 'en' });
    expect(status).toBe(200);
    expectNoneOf(otherOf(me()), body);
    expectNoneOf(otherOf(me()), anthropic.requests().slice(before));
    // Each idea's count of new outfits comes from the closet: a sibling's pieces would change it.
    const twin = name === 'ana' ? anaTwin : beaTwin;
    const alone = await invoke(twin.client, 'for-you', { language: 'en' });
    const ideas = (answer: unknown) => (answer as { ideas: { id: string; newOutfits: number }[] }).ideas.map(({ id, newOutfits }) => [id, newOutfits]);
    expect(ideas(body)).toEqual(ideas(alone.body));
  }, FUNCTION_TIMEOUT_MS);

  test('the stylist sees only my closet', async () => {
    anthropic.respondWith(claudeText('Wear what you love.'));
    const before = anthropic.requests().length;
    const { status, body } = await invoke(me().client, 'stylist', { messages: [{ role: 'user', text: 'What should I wear?' }], date: today(), language: 'en' });
    expect(status).toBe(200);
    expectNoneOf(otherOf(me()), body);
    const sent = anthropic.requests().slice(before);
    expect(sent.length).toBeGreaterThan(0);
    expectNoneOf(otherOf(me()), sent);
    // The summary is JSON inside the system text: unescape it to read its categories.
    const text = JSON.stringify(sent).replaceAll('\\"', '"');
    for (const category of categoriesOf(me())) expect(text).toContain(`"category":"${category}"`);
    for (const category of categoriesOf(otherOf(me()))) expect(text).not.toContain(`"category":"${category}"`);
  }, FUNCTION_TIMEOUT_MS);

  test('trip-plan packs only my own pieces', async () => {
    const { status, body } = await invoke(me().client, 'trip-plan', {
      city: 'Madrid',
      start: daysFrom(today(), 2),
      end: daysFrom(today(), 3),
      occasion: null,
      language: 'en',
      date: today(),
    });
    expect(status).toBe(200);
    const plan = body as { days: { garmentIds: string[] | null }[]; packing: { items: { garmentId: string }[] }[] };
    for (const day of plan.days) expectOwn(me(), day.garmentIds ?? []);
    for (const group of plan.packing) expectOwn(me(), group.items.map((item) => item.garmentId));
    expectNoneOf(otherOf(me()), body);
  }, FUNCTION_TIMEOUT_MS);

  test('buy-check compares a photo with my closet alone', async () => {
    // The mock reads the photo as navy jeans, which only Ana owns.
    anthropic.respondWith({ status: 200, body: claudeFixture('claude-ok') });
    const { status, body } = await invoke(me().client, 'buy-check', { image: PHOTO, mediaType: 'image/webp', date: today(), language: 'en' });
    expect(status).toBe(200);
    const duplicates = (body as { duplicates: { id: string }[] }).duplicates;
    expectOwn(me(), duplicates.map((duplicate) => duplicate.id));
    if (me() === bea) expect(duplicates).toEqual([]);
    expectNoneOf(otherOf(me()), body);
  }, FUNCTION_TIMEOUT_MS);

  test('resale-draft refuses the other member’s shared piece before spending anything', async () => {
    const theirs = Object.values(otherOf(me()).garments)[0] ?? '';
    const before = anthropic.requests().length;
    const { status } = await invoke(me().client, 'resale-draft', { garmentId: theirs, language: 'en', date: today() });
    expect(status).toBe(404);
    expect(anthropic.requests().length).toBe(before);
  }, FUNCTION_TIMEOUT_MS);

  test('the export carries my rows and my household’s id, never the other member’s pieces', async () => {
    const { status, body } = await invoke(me().client, 'export-data', {});
    expect(status).toBe(200);
    const file = body as { garments: { id: string }[]; photos: { garmentId: string }[]; householdId: string | null };
    expectOwn(me(), file.garments.map((garment) => garment.id));
    expect(file.garments).toHaveLength(Object.keys(me().garments).length);
    expect(typeof file.householdId).toBe('string');
    expectNoneOf(otherOf(me()), body);
  }, FUNCTION_TIMEOUT_MS);
});

test('the weekly summary counts each member’s own pieces only', async () => {
  const service = serviceClient();
  for (const who of [ana, bea]) {
    const token = `ExponentPushToken[leak-${who.id.slice(0, 8)}]`;
    expect((await service.from('push_tokens').insert({ user_id: who.id, token, platform: 'android', weekly: true, device_secret_hash: 'a'.repeat(64) })).error).toBeNull();
  }

  const { data, error } = await service.rpc('weekly_summary_targets');
  expect(error).toBeNull();
  const rows = (data ?? []) as { user_id: string; unused: number }[];
  // Ana's own four, the sneakers Bea has included; Bea's new pieces and Ana's shared ones count for nobody else.
  expect(rows.find((row) => row.user_id === ana.id)?.unused).toBe(Object.keys(ANA_CLOSET).length);
  expect(rows.find((row) => row.user_id === bea.id)).toBeUndefined();
}, FUNCTION_TIMEOUT_MS);
