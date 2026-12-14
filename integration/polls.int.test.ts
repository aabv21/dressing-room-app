// integration/polls.int.test.ts
//
// Polls by link on the local stack: poll-create (the flag, the uploaded images, the quota), poll-public's view and
// vote with every cap, its CORS, expiry and the daily cleanup with poll-sweep, RLS between two users, and the account
// deletion's cascade and Storage sweep. Needs `pnpm db:start` (restarted after a new function) and the local env.

import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import type { Database } from '../src/lib/database.types';
import { closePoll, deletePoll, getPoll, invokePollCreate, listPolls, signPollImages, uploadPollImages } from '../src/polls/pollRepository';
import {
  anonClient,
  createUser,
  deleteUser,
  edgeRuntimeCall,
  invokeFunction as invoke,
  loadIntegrationEnv,
  localSecret,
  runSql,
  serviceClient,
  uniqueEmail,
} from './helpers';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;
type User = { id: string; email: string; client: Client };

const PASSWORD = 'Password123!';
const PAGE = 'https://aabv21.github.io';
const PHOTO = readFileSync(new URL('fixtures/garment.webp', import.meta.url));
const API = (): string => process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';

let owner: User;
let other: User;

async function signedInUser(label: string): Promise<User> {
  const email = uniqueEmail(label);
  const id = await createUser(email, PASSWORD);
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  return { id, email, client };
}

const setPollsFlag = async (on: boolean): Promise<void> => {
  const { error } = await serviceClient().from('app_config').update({ polls: on }).eq('id', true);
  expect(error).toBeNull();
};

/** A fresh benchmark-range address per test, so the per-network limits of one test never reach another. */
const newIp = (): string => `198.18.${String(randomInt(0, 256))}.${String(randomInt(1, 255))}`;

async function uploadImages(user: User, pollId: string, count: number): Promise<void> {
  for (let n = 1; n <= count; n += 1) {
    const { error } = await user.client.storage
      .from('garments')
      .upload(`${user.id}/polls/${pollId}/${String(n)}.webp`, PHOTO, { contentType: 'image/webp', upsert: true });
    expect(error).toBeNull();
  }
}

/** A published poll: its images uploaded by the owner, then poll-create. */
async function createPoll(user: User, options = 2, hours = 24): Promise<{ pollId: string; token: string; expiresAt: string }> {
  const pollId = randomUUID();
  await uploadImages(user, pollId, options);
  const { status, body } = await invoke(user.client, 'poll-create', { pollId, question: 'which_one', options, hours, day: null });
  expect(status).toBe(200);
  return body as { pollId: string; token: string; expiresAt: string };
}

type Public = { status: number; headers: Headers; body: Record<string, unknown> | null };

/** `ip` stands in for Cloudflare's `cf-connecting-ip` (null: no Cloudflare in front); `headers` adds any others. */
type CallOptions = { origin?: string | null; ip?: string | null; method?: string; headers?: Record<string, string> };

async function publicCall(body: unknown, { origin = PAGE, ip = '198.18.0.1', method = 'POST', headers = {} }: CallOptions = {}): Promise<Public> {
  const response = await fetch(`${API()}/functions/v1/poll-public`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(ip === null ? {} : { 'cf-connecting-ip': ip }),
      ...(origin === null ? {} : { origin }),
      ...headers,
    },
    ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text === '' ? null : (JSON.parse(text) as Record<string, unknown>) };
}

const view = (token: string, voterId: string = randomUUID(), ip?: string) =>
  publicCall({ op: 'view', token, voterId }, ip === undefined ? {} : { ip });
const vote = (token: string, option: number, voterId: string = randomUUID(), ip: string = newIp()) =>
  publicCall({ op: 'vote', token, voterId, option }, { ip });

/** Today's salt for the hourly network hash (the day's salt is the same for every poll). */
async function daySalt(): Promise<string> {
  const salts = await serviceClient().rpc('poll_vote_salts', { p_token_hash: '0'.repeat(64) });
  expect(salts.error).toBeNull();
  return (salts.data as { day_salt: string }).day_salt;
}

const hmacHex = (salt: string, value: string): string => createHmac('sha256', Buffer.from(salt, 'hex')).update(value).digest('hex');

/** A poll stored straight through the service role's RPC, for tests that need many quickly (no images, no quota). */
async function quickPoll(user: User): Promise<{ pollId: string; token: string }> {
  const token = randomBytes(16).toString('base64url');
  const pollId = randomUUID();
  const created = await serviceClient().rpc('create_poll', {
    p_id: pollId,
    p_user_id: user.id,
    p_token_hash: createHash('sha256').update(token).digest('hex'),
    p_question: 'which_one',
    p_option_count: 2,
    p_hours: 24,
  });
  expect(created.error).toBeNull();
  return { pollId, token };
}

async function counts(pollId: string): Promise<number[]> {
  const { data, error } = await serviceClient().from('poll_options').select('position, votes').eq('poll_id', pollId).order('position');
  expect(error).toBeNull();
  return (data ?? []).map((row) => row.votes);
}

/** Moves a poll's clock back: created `daysAgo + 1` days ago, expired `daysAgo` days ago. */
async function expire(pollId: string, daysAgo: number): Promise<void> {
  const at = (days: number): string => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await serviceClient().from('polls').update({ created_at: at(daysAgo + 1), expires_at: at(daysAgo) }).eq('id', pollId);
  expect(error).toBeNull();
}

async function objectsUnder(prefix: string): Promise<string[]> {
  const { data, error } = await serviceClient().storage.from('garments').list(prefix, { limit: 100 });
  expect(error).toBeNull();
  return (data ?? []).map((entry) => entry.name);
}

beforeAll(async () => {
  await setPollsFlag(true);
  owner = await signedInUser('polls-owner');
  other = await signedInUser('polls-other');
});

// The owner makes more polls than a day allows; each test starts with the day's uses back.
beforeEach(async () => {
  expect((await serviceClient().from('usage_counters').delete().eq('user_id', owner.id)).error).toBeNull();
});

afterAll(async () => {
  await setPollsFlag(false);
  await deleteUser(owner.id);
  await deleteUser(other.id);
});

describe('creating', () => {
  test('poll-create publishes uploaded images under a 22-character token, the owner reading the poll but never its hash', async () => {
    const { pollId, token, expiresAt } = await createPoll(owner);
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(Math.abs(Date.parse(expiresAt) - Date.now() - 24 * 60 * 60 * 1000)).toBeLessThan(60_000);

    const { data } = await owner.client.from('polls').select('id, question, option_count, closed_at').eq('id', pollId);
    expect(data).toEqual([{ id: pollId, question: 'which_one', option_count: 2, closed_at: null }]);
    const options = await owner.client.from('poll_options').select('position, votes').eq('poll_id', pollId).order('position');
    expect(options.data).toEqual([
      { position: 1, votes: 0 },
      { position: 2, votes: 0 },
    ]);
    const hash = await owner.client.from('polls').select('token_hash');
    expect(hash.error?.code).toBe('42501');
  });

  test('409 images_missing when an image never arrived, and 403 while the owner has polls off', async () => {
    const pollId = randomUUID();
    await uploadImages(owner, pollId, 1);
    expect((await invoke(owner.client, 'poll-create', { pollId, question: 'today', options: 2, hours: 3, day: null })).body).toEqual({
      error: 'images_missing',
    });
    await setPollsFlag(false);
    try {
      const off = await invoke(owner.client, 'poll-create', { pollId, question: 'today', options: 2, hours: 3, day: null });
      expect(off).toEqual({ status: 403, body: { error: 'disabled' } });
    } finally {
      await setPollsFlag(true);
    }
    await owner.client.storage.from('garments').remove([`${owner.id}/polls/${pollId}/1.webp`]);
  });

  test('five polls a day, then 429', async () => {
    const busy = await signedInUser('polls-busy');
    try {
      for (let n = 0; n < 5; n += 1) await createPoll(busy);
      const pollId = randomUUID();
      await uploadImages(busy, pollId, 2);
      expect(await invoke(busy.client, 'poll-create', { pollId, question: 'work', options: 2, hours: 24, day: null })).toEqual({
        status: 429,
        body: { error: 'over_quota' },
      });
    } finally {
      await deleteUser(busy.id);
    }
  });
});

describe('voting', () => {
  test('before voting no counts; the images load from their signed links; after voting the counts', async () => {
    const { pollId, token } = await createPoll(owner);
    const voter = randomUUID();
    const before = await view(token, voter);
    expect(before.status).toBe(200);
    expect(before.body).toMatchObject({ question: 'which_one', optionCount: 2, open: true, closed: false, myVote: null, counts: null });
    const options = before.body?.options as { position: number; imageUrl: string }[];
    expect(options.map(({ position }) => position)).toEqual([1, 2]);
    // The function signs with its own gateway URL; the page loads the same path from its API origin.
    const signed = new URL(options[0]?.imageUrl ?? '');
    expect(signed.pathname).toBe(`/storage/v1/object/sign/garments/${owner.id}/polls/${pollId}/1.webp`);
    const image = await fetch(`${API()}${signed.pathname}${signed.search}`);
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/webp');

    const voted = await vote(token, 2, voter);
    expect(voted.status).toBe(200);
    expect(voted.body).toMatchObject({ myVote: 2, counts: [0, 1] });
    expect(await counts(pollId)).toEqual([0, 1]);
  });

  test('one vote per voter id: a second answers the first, and the count stays', async () => {
    const { pollId, token } = await createPoll(owner);
    const voter = randomUUID();
    expect((await vote(token, 1, voter)).status).toBe(200);
    const again = await vote(token, 2, voter);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ myVote: 1, counts: [1, 0] });
    expect(await counts(pollId)).toEqual([1, 0]);
  });

  test('three votes per network in one poll, then 409 network_limit', async () => {
    const { token } = await createPoll(owner);
    const ip = newIp();
    for (let n = 0; n < 3; n += 1) expect((await vote(token, 1, randomUUID(), ip)).status).toBe(200);
    expect(await vote(token, 1, randomUUID(), ip)).toMatchObject({ status: 409, body: { error: 'network_limit' } });
  });

  test("without Cloudflare's header, rotating x-forwarded-for buys nothing: every such vote shares one bucket under the same caps", async () => {
    const { token } = await createPoll(owner);
    // The shared bucket's hourly count outlives a run; start this one from zero.
    const unknown = hmacHex(await daySalt(), 'unknown');
    expect((await serviceClient().from('poll_votes').delete().eq('ip_hash', `\\x${unknown}`)).error).toBeNull();
    const forged = (n: number) =>
      publicCall({ op: 'vote', token, voterId: randomUUID(), option: 1 }, { ip: null, headers: { 'x-forwarded-for': `203.0.113.${String(n)}` } });
    for (let n = 1; n <= 3; n += 1) expect((await forged(n)).status).toBe(200);
    expect(await forged(4)).toMatchObject({ status: 409, body: { error: 'network_limit' } });
  });

  test("thirty votes per network an hour across polls, then 429 (seeded with that day's salted hash)", async () => {
    const seeded = await createPoll(owner);
    const target = await createPoll(owner);
    const ip = newIp();
    const hash = hmacHex(await daySalt(), ip);
    const rows = Array.from({ length: 30 }, () => ({ poll_id: seeded.pollId, voter_id: randomUUID(), position: 1, ip_hash: `\\x${hash}`, net_hash: `\\x${hash}` }));
    expect((await serviceClient().from('poll_votes').insert(rows)).error).toBeNull();
    expect(await vote(target.token, 1, randomUUID(), ip)).toMatchObject({ status: 429, body: { error: 'rate_limited' } });
  });

  test('ten votes at once from one network into one poll: exactly three count', async () => {
    const { pollId, token } = await quickPoll(owner);
    const ip = newIp();
    const answers = await Promise.all(Array.from({ length: 10 }, () => vote(token, 1, randomUUID(), ip)));
    expect(answers.filter(({ status }) => status === 200)).toHaveLength(3);
    expect(answers.filter(({ status, body }) => status === 409 && body?.error === 'network_limit')).toHaveLength(7);
    expect(await counts(pollId)).toEqual([3, 0]);
  });

  test('votes at once from one network across polls stop at thirty in the hour', async () => {
    const seeded = await quickPoll(owner);
    const ip = newIp();
    const hash = hmacHex(await daySalt(), ip);
    const rows = Array.from({ length: 28 }, () => ({ poll_id: seeded.pollId, voter_id: randomUUID(), position: 1, ip_hash: `\\x${hash}`, net_hash: `\\x${hash}` }));
    expect((await serviceClient().from('poll_votes').insert(rows)).error).toBeNull();
    const targets = await Promise.all(Array.from({ length: 5 }, () => quickPoll(owner)));
    const answers = await Promise.all(targets.map(({ token }) => vote(token, 2, randomUUID(), ip)));
    expect(answers.filter(({ status }) => status === 200)).toHaveLength(2);
    expect(answers.filter(({ status, body }) => status === 429 && body?.error === 'rate_limited')).toHaveLength(3);
  });

  test('two hundred votes a poll, then 409 full', async () => {
    const { pollId, token } = await createPoll(owner);
    expect((await serviceClient().from('poll_options').update({ votes: 100 }).eq('poll_id', pollId)).error).toBeNull();
    expect(await vote(token, 1)).toMatchObject({ status: 409, body: { error: 'full' } });
  });

  test('a token no poll has is 404, and malformed input 400', async () => {
    expect(await view('AAAAAAAAAAAAAAAAAAAAAA')).toMatchObject({ status: 404, body: { error: 'not_found' } });
    expect(await publicCall({ op: 'view', token: 'short', voterId: randomUUID() })).toMatchObject({ status: 400 });
    expect(await publicCall({ op: 'vote', token: 'AAAAAAAAAAAAAAAAAAAAAA', voterId: randomUUID(), option: 9 })).toMatchObject({ status: 400 });
  });
});

describe('closing, expiry and cleanup', () => {
  test('the owner closes a poll early: no more votes, and it reads as closed', async () => {
    const { pollId, token } = await createPoll(owner);
    const closed = await owner.client.from('polls').update({ closed_at: new Date().toISOString() }).eq('id', pollId).select('closed_at');
    expect(closed.data).toHaveLength(1);
    expect(await vote(token, 1)).toMatchObject({ status: 410, body: { error: 'closed' } });
    expect((await view(token)).body).toMatchObject({ open: false, closed: true });
  });

  test('an expired poll takes no vote; a voter still sees the result, someone else nothing', async () => {
    const { pollId, token } = await createPoll(owner);
    const voter = randomUUID();
    expect((await vote(token, 2, voter)).status).toBe(200);
    await expire(pollId, 1);
    expect(await vote(token, 1)).toMatchObject({ status: 410, body: { error: 'closed' } });
    expect((await view(token, voter)).body).toMatchObject({ open: false, myVote: 2, counts: [0, 1] });
    const stranger = await view(token);
    expect(stranger.body).toMatchObject({ open: false, myVote: null, counts: null, options: [] });
  });

  test('7 days past expiry the daily cleanup deletes the votes, and poll-sweep the images and the rows', async () => {
    const { pollId, token } = await createPoll(owner);
    expect((await vote(token, 1)).status).toBe(200);
    const recent = await createPoll(owner);
    expect((await vote(recent.token, 1)).status).toBe(200);
    await expire(pollId, 8);
    await expire(recent.pollId, 6);

    await runSql('select public.poll_cleanup()');
    const votes = await serviceClient().from('poll_votes').select('poll_id').in('poll_id', [pollId, recent.pollId]);
    expect((votes.data ?? []).map((row) => row.poll_id)).toEqual([recent.pollId]);

    // pg_net posts to poll-sweep after the transaction; give it a few seconds.
    let rows = 1;
    for (let attempt = 0; attempt < 30 && rows > 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      rows = (await serviceClient().from('polls').select('id').eq('id', pollId)).data?.length ?? 1;
    }
    expect(rows).toBe(0);
    expect(await objectsUnder(`${owner.id}/polls/${pollId}`)).toEqual([]);
    expect(await objectsUnder(`${owner.id}/polls/${recent.pollId}`)).toEqual(['1.webp', '2.webp']);
    expect((await serviceClient().from('polls').select('id').eq('id', recent.pollId)).data).toHaveLength(1);
  });

  test("poll-sweep refuses a call without the cron job's secret", async () => {
    const call = (secret: string | null) =>
      fetch(`${API()}/functions/v1/poll-sweep`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(secret === null ? {} : { 'x-webhook-secret': secret }) },
        body: '{}',
      });
    expect((await call(null)).status).toBe(401);
    expect((await call('guess')).status).toBe(401);
    expect((await call(localSecret('POLL_SWEEP_SECRET'))).status).toBe(200);
  });
});

describe('between two users', () => {
  test("B reads, closes and deletes none of A's polls, and nobody reads a vote or a salt", async () => {
    const { pollId } = await createPoll(owner);
    expect((await other.client.from('polls').select('id').eq('id', pollId)).data).toEqual([]);
    expect((await other.client.from('poll_options').select('poll_id').eq('poll_id', pollId)).data).toEqual([]);
    expect((await other.client.from('polls').update({ closed_at: new Date().toISOString() }).eq('id', pollId).select('id')).data).toEqual([]);
    expect((await other.client.from('polls').delete().eq('id', pollId).select('id')).data).toEqual([]);
    expect((await serviceClient().from('polls').select('closed_at').eq('id', pollId)).data).toEqual([{ closed_at: null }]);

    for (const client of [owner.client, other.client, anonClient()]) {
      expect((await client.from('poll_votes').select('poll_id')).error?.code).toBe('42501');
      expect((await client.from('poll_salts').select('day')).error?.code).toBe('42501');
    }
    expect((await anonClient().from('polls').select('id')).error?.code).toBe('42501');
    expect((await anonClient().from('poll_options').select('poll_id')).error?.code).toBe('42501');
    expect((await other.client.rpc('poll_vote_salts', { p_token_hash: '0'.repeat(64) })).error).not.toBeNull();
  });

  test("B can't put an image into A's poll folder", async () => {
    const { pollId } = await createPoll(owner);
    const { error } = await other.client.storage
      .from('garments')
      .upload(`${owner.id}/polls/${pollId}/1.webp`, PHOTO, { contentType: 'image/webp', upsert: true });
    expect(error).not.toBeNull();
  });

  test('the owner deletes a poll: its images, its row and its link go', async () => {
    const { pollId, token } = await createPoll(owner);
    const removed = await owner.client.storage.from('garments').remove([1, 2].map((n) => `${owner.id}/polls/${pollId}/${String(n)}.webp`));
    expect(removed.error).toBeNull();
    expect((await owner.client.from('polls').delete().eq('id', pollId).select('id')).data).toEqual([{ id: pollId }]);
    expect(await objectsUnder(`${owner.id}/polls/${pollId}`)).toEqual([]);
    expect((await view(token)).status).toBe(404);
  });
});

describe("the app's poll repository", () => {
  test('uploads, publishes, lists, reads the live counts, signs the images, closes and deletes, as the owner only', async () => {
    const pollId = randomUUID();
    expect(await uploadPollImages(owner.id, pollId, [PHOTO, PHOTO], owner.client)).toBe(true);
    const created = await invokePollCreate({ pollId, question: 'event', options: 2, hours: 3, day: null }, owner.client);
    expect(created.ok).toBe(true);
    const token = created.ok ? created.result.token : '';

    expect((await listPolls(owner.client)).find((poll) => poll.id === pollId)).toMatchObject({ question: 'event', optionCount: 2, counts: [0, 0], closedAt: null });
    expect((await listPolls(other.client)).some((poll) => poll.id === pollId)).toBe(false);
    expect(await getPoll(pollId, other.client)).toBeNull();

    expect((await vote(token, 2)).status).toBe(200);
    expect((await getPoll(pollId, owner.client))?.counts).toEqual([0, 1]);

    const urls = await signPollImages(owner.id, { id: pollId, optionCount: 2 }, owner.client);
    expect([...urls.keys()]).toEqual([1, 2]);
    expect((await fetch(urls.get(1) ?? '')).status).toBe(200);

    expect(await closePoll(pollId, other.client)).toEqual({ ok: false, error: 'unknown' });
    expect(await closePoll(pollId, owner.client)).toEqual({ ok: true });
    expect((await getPoll(pollId, owner.client))?.closedAt).toEqual(expect.any(String));
    expect(await closePoll(pollId, owner.client)).toEqual({ ok: false, error: 'unknown' });

    expect(await deletePoll(owner.id, { id: pollId, optionCount: 2 }, owner.client)).toEqual({ ok: true });
    expect(await getPoll(pollId, owner.client)).toBeNull();
    expect(await objectsUnder(`${owner.id}/polls/${pollId}`)).toEqual([]);
  });

  test("the missing-image refusal, as the app reads it", async () => {
    const pollId = randomUUID();
    expect(await invokePollCreate({ pollId, question: 'work', options: 2, hours: 24, day: null }, owner.client)).toEqual({ ok: false, error: 'images_missing' });
  });
});

describe('CORS', () => {
  // The function's own answers, straight from the Edge Runtime (see `edgeRuntimeCall`).
  const VIEW_BODY = JSON.stringify({ op: 'view', token: 'AAAAAAAAAAAAAAAAAAAAAA', voterId: '60000000-0000-4000-8000-000000000001' });
  const preflight = (origin: string) => edgeRuntimeCall('poll-public', 'OPTIONS', { origin, 'access-control-request-method': 'POST' });
  const post = (origin: string | null) =>
    edgeRuntimeCall('poll-public', 'POST', { 'content-type': 'application/json', ...(origin === null ? {} : { origin }) }, VIEW_BODY);

  test('a preflight from the page is answered for its origin only, and so is the call', async () => {
    const answered = await preflight(PAGE);
    expect(answered.status).toBe(204);
    expect(answered.headers.get('access-control-allow-origin')).toBe(PAGE);
    expect(answered.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS');
    const called = await post(PAGE);
    expect(called.status).toBe(404);
    expect(called.headers.get('access-control-allow-origin')).toBe(PAGE);
    expect(called.headers.get('cache-control')).toBe('no-store');
  });

  test("the local page's origin only because local config names it", async () => {
    const local = localSecret('POLL_LOCAL_ORIGIN');
    expect((await preflight(local)).headers.get('access-control-allow-origin')).toBe(local);
  });

  test.each([['https://evil.example'], ['null'], ['http://127.0.0.1:9999']])('403 and no CORS header for %s', async (origin) => {
    for (const answered of [await preflight(origin), await post(origin)]) {
      expect(answered.status).toBe(403);
      expect(answered.headers.has('access-control-allow-origin')).toBe(false);
    }
  });

  test('403 with no Origin at all, through the gateway too', async () => {
    expect((await post(null)).status).toBe(403);
    expect((await publicCall({ op: 'view', token: 'AAAAAAAAAAAAAAAAAAAAAA', voterId: randomUUID() }, { origin: null })).status).toBe(403);
    expect((await publicCall({ op: 'view', token: 'AAAAAAAAAAAAAAAAAAAAAA', voterId: randomUUID() }, { origin: 'https://evil.example' })).status).toBe(403);
  });
});

describe('account deletion', () => {
  test("delete-account removes the user's polls, their options and votes, and their images", async () => {
    const leaving = await signedInUser('polls-leaving');
    const { pollId, token } = await createPoll(leaving, 3);
    expect((await vote(token, 3)).status).toBe(200);
    expect(await objectsUnder(`${leaving.id}/polls/${pollId}`)).toEqual(['1.webp', '2.webp', '3.webp']);

    const { status } = await invoke(leaving.client, 'delete-account', {});
    expect(status).toBe(200);

    expect((await serviceClient().from('polls').select('id').eq('id', pollId)).data).toEqual([]);
    expect((await serviceClient().from('poll_options').select('poll_id').eq('poll_id', pollId)).data).toEqual([]);
    expect((await serviceClient().from('poll_votes').select('poll_id').eq('poll_id', pollId)).data).toEqual([]);
    expect(await objectsUnder(`${leaving.id}/polls/${pollId}`)).toEqual([]);
    expect((await view(token)).status).toBe(404);
  });
});
