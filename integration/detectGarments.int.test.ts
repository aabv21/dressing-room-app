// integration/detectGarments.int.test.ts
//
// `detect-garments` end to end on the local stack: a signed-in caller's photo, the `detection` quota on the
// local day, and Claude (here `mockAnthropic.ts` on the host). Nothing about the photo is stored.
//
// Needs the Edge Runtime: `pnpm db:start` (or `db:start:ci`, which keeps it) and `pnpm env:local`.

import { readFileSync } from 'node:fs';

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import type { Database } from '../src/lib/database.types';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, serviceClient, uniqueEmail } from './helpers';
import { isDetectionRequest, type MockAnthropic, startMockAnthropic } from './mockAnthropic';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;

const PASSWORD = 'Password123!';
const FUNCTION_TIMEOUT_MS = 60_000;
const DAILY_LIMIT = 10;

// Fixed paths in this repo, never user input.
const PHOTO = readFileSync(new URL('fixtures/garment.webp', import.meta.url)).toString('base64');
function claudeFixture(name: string): unknown {
  const url = new URL(`../supabase/functions/_shared/__tests__/fixtures/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as unknown;
}

let mock: MockAnthropic;
let userId: string;
let client: Client;

const today = (): string => new Date().toISOString().slice(0, 10);
const photo = (): Record<string, unknown> => ({ image: PHOTO, mediaType: 'image/webp', date: today() });

async function invoke(body: Record<string, unknown>, as: Client = client): Promise<{ status: number | undefined; body: unknown }> {
  const result = await as.functions.invoke<unknown>('detect-garments', { body });
  const { response } = result;
  if (result.error === null) return { status: response?.status, body: result.data };
  const failed = response?.clone();
  return { status: failed?.status, body: failed === undefined ? null : ((await failed.json()) as unknown) };
}

async function detectionsUsed(): Promise<number> {
  const { data, error } = await serviceClient().from('usage_counters').select('count').eq('user_id', userId).eq('kind', 'detection');
  expect(error).toBeNull();
  return (data ?? []).reduce((sum, row) => sum + row.count, 0);
}

beforeAll(async () => {
  mock = await startMockAnthropic();
  // Extraction keeps its own answer: only the detection request gets the boxes.
  mock.respondWith({ status: 200, body: claudeFixture('claude-ok') });
  mock.respondWhen(isDetectionRequest, { status: 200, body: claudeFixture('claude-detection') });

  const email = uniqueEmail('detect-user');
  userId = await createUser(email, PASSWORD);
  client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
}, FUNCTION_TIMEOUT_MS);

afterAll(async () => {
  try {
    await mock.close();
  } finally {
    await deleteUser(userId);
  }
});

test('a signed-in caller gets the boxes Claude found, ordered top to bottom, and spends one detection use', async () => {
  const callsBefore = mock.calls();

  const { status, body } = await invoke(photo());

  expect(status).toBe(200);
  expect(body).toEqual({
    garments: [
      { category: 'shirt', box: [262, 168, 708, 498], confidence: 'high' },
      { category: 'jeans', box: [318, 452, 652, 905], confidence: 'high' },
      { category: 'sneakers', box: [300, 880, 690, 990], confidence: 'medium' },
    ],
  });
  expect(mock.calls()).toBe(callsBefore + 1);
  expect(await detectionsUsed()).toBe(1);
}, FUNCTION_TIMEOUT_MS);

test('the request reaching Claude carries the photo and the detection schema', () => {
  const last = mock.requests().at(-1) as { messages: { content: { type: string; source?: { data: string } }[] }[] };
  expect(isDetectionRequest(last)).toBe(true);
  expect(last.messages[0]?.content[0]?.source?.data).toBe(PHOTO);
}, FUNCTION_TIMEOUT_MS);

test('stores nothing about the photo: no object in the bucket and no garment', async () => {
  const { data: objects, error } = await serviceClient().storage.from('garments').list(userId);
  expect(error).toBeNull();
  expect(objects ?? []).toEqual([]);
  const { count } = await serviceClient().from('garments').select('id', { count: 'exact', head: true }).eq('user_id', userId);
  expect(count).toBe(0);
}, FUNCTION_TIMEOUT_MS);

test('an image whose bytes are not the declared type answers 400 without spending the quota', async () => {
  const { status, body } = await invoke({ ...photo(), mediaType: 'image/jpeg' });
  expect(status).toBe(400);
  expect(body).toEqual({ error: 'invalid_input' });
  expect(await detectionsUsed()).toBe(1);
}, FUNCTION_TIMEOUT_MS);

test('the anon key answers 401 and spends nothing', async () => {
  const { status } = await invoke(photo(), anonClient());
  expect(status).toBe(401);
  expect(await detectionsUsed()).toBe(1);
}, FUNCTION_TIMEOUT_MS);

test('the eleventh scan of the day answers 429 over_quota without calling Claude', async () => {
  const { error } = await serviceClient()
    .from('usage_counters')
    .update({ count: DAILY_LIMIT })
    .eq('user_id', userId)
    .eq('kind', 'detection');
  expect(error).toBeNull();
  const callsBefore = mock.calls();

  const { status, body } = await invoke(photo());

  expect(status).toBe(429);
  expect(body).toEqual({ error: 'over_quota' });
  expect(mock.calls()).toBe(callsBefore);
}, FUNCTION_TIMEOUT_MS);
