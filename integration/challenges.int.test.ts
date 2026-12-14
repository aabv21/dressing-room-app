// integration/challenges.int.test.ts
//
// Personal challenges on the local stack: the column grants and RLS between two users, and the one open
// challenge per user that the partial unique index holds. Needs `pnpm db:start` and the local env.

import { randomUUID } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import { completeChallenge, fetchLatestChallenge, pauseChallenge, resumeChallenge, startChallenge } from '../src/challenges/challengeRepository';
import type { Database } from '../src/lib/database.types';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, uniqueEmail } from './helpers';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;

const PASSWORD = 'Password123!';

let owner: { id: string; email: string; client: Client };
let other: { id: string; email: string; client: Client };
let phones: { id: string; email: string; client: Client };

async function signedInUser(label: string): Promise<{ id: string; email: string; client: Client }> {
  const email = uniqueEmail(label);
  const id = await createUser(email, PASSWORD);
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  return { id, email, client };
}

/** Another phone signed in to the same account. */
async function secondPhone(user: { email: string }): Promise<Client> {
  const client = anonClient();
  expect(await signInWithEmail(user.email, PASSWORD, client)).toEqual({ ok: true });
  return client;
}

/** The UTC day `n` days from now: the table's checks and the app's filters compare days, so the tests can't use fixed dates. */
const day = (n = 0): string => new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const today = (): string => day(0);

const week = { kind: 'log_days', target: 4, starts_on: day(0), ends_on: day(6) } as const;

beforeAll(async () => {
  owner = await signedInUser('challenges-owner');
  other = await signedInUser('challenges-other');
  phones = await signedInUser('challenges-phones');
});

afterAll(async () => {
  await deleteUser(owner.id);
  await deleteUser(other.id);
  await deleteUser(phones.id);
});

test('a user starts a challenge, and a second open one is refused with 23505', async () => {
  const id = randomUUID();
  const first = await owner.client.from('challenges').insert({ id, ...week }).select('id, user_id').single();
  expect(first.error).toBeNull();
  expect(first.data).toEqual({ id, user_id: owner.id });

  const second = await owner.client.from('challenges').insert({ ...week, kind: 'let_go', target: 3 });
  expect(second.error?.code).toBe('23505');
});

test('pause, resume with a later end, and completion go through the column grants', async () => {
  const open = await owner.client.from('challenges').select('id').is('completed_at', null).is('ended_at', null).single();
  expect(open.error).toBeNull();
  const id = open.data?.id ?? '';

  const paused = await owner.client.from('challenges').update({ paused_at: 'now' }).eq('id', id).select('paused_at').single();
  expect(paused.data?.paused_at).toEqual(expect.any(String));

  // Rested less than a day: the guard allows the end one day later at most.
  const tooFar = await owner.client.from('challenges').update({ paused_at: null, ends_on: day(9) }).eq('id', id);
  expect(tooFar.error?.code).toBe('23514');
  const resumed = await owner.client.from('challenges').update({ paused_at: null, ends_on: day(7) }).eq('id', id).select('paused_at, ends_on').single();
  expect(resumed.data).toEqual({ paused_at: null, ends_on: day(7) });

  const completed = await owner.client.from('challenges').update({ completed_at: 'now' }).eq('id', id).select('completed_at').single();
  expect(completed.data?.completed_at).toEqual(expect.any(String));

  // Closed, so a new one can start.
  const next = await owner.client.from('challenges').insert({ ...week, kind: 'color_variety', target: 5 });
  expect(next.error).toBeNull();
});

test('kind, target and start never change, and a challenge is never deleted', async () => {
  const kind = await owner.client.from('challenges').update({ kind: 'let_go' }).eq('user_id', owner.id);
  expect(kind.error?.code).toBe('42501');
  const target = await owner.client.from('challenges').update({ target: 9 }).eq('user_id', owner.id);
  expect(target.error?.code).toBe('42501');
  const start = await owner.client.from('challenges').update({ starts_on: day(-7) }).eq('user_id', owner.id);
  expect(start.error?.code).toBe('42501');
  const removed = await owner.client.from('challenges').delete().eq('user_id', owner.id);
  expect(removed.error?.code).toBe('42501');
});

test("another user can't read, change or add to someone's challenges", async () => {
  const read = await other.client.from('challenges').select('id').eq('user_id', owner.id);
  expect(read.error).toBeNull();
  expect(read.data).toEqual([]);

  const ended = await other.client.from('challenges').update({ ended_at: 'now' }).eq('user_id', owner.id).select('id');
  expect(ended.error).toBeNull();
  expect(ended.data).toEqual([]);

  const forged = await other.client.from('challenges').insert({ ...week, user_id: owner.id });
  expect(forged.error?.code).toBe('42501');

  const own = await owner.client.from('challenges').select('ended_at').is('completed_at', null);
  expect(own.data).toEqual([{ ended_at: null }]);
});

describe('the app’s repository', () => {
  const choice = { kind: 'log_days', target: 3, startsOn: day(0), endsOn: day(6) } as const;

  test('two phones start at once: the second hears it is taken; a retried start of the same id succeeds', async () => {
    const id = randomUUID();
    const first = await startChallenge({ id, ...choice }, null, phones.client);
    expect(first.ok && first.challenge).toMatchObject({ id, kind: 'log_days', target: 3, pausedAt: null });

    const retried = await startChallenge({ id, ...choice }, null, phones.client);
    expect(retried.ok && retried.challenge.id).toBe(id);

    const other = await secondPhone(phones);
    expect(await startChallenge({ id: randomUUID(), ...choice, kind: 'let_go' }, null, other)).toEqual({ ok: false, error: 'taken' });
  });

  test('pause, resume and complete, then a lapsed one closes as the next starts', async () => {
    const open = await fetchLatestChallenge(phones.client);
    const id = open?.id ?? '';

    const paused = await pauseChallenge(id, today(), phones.client);
    expect(paused.ok && paused.challenge.pausedAt).toEqual(expect.any(String));
    // A second pause from a stale phone keeps the first stamp.
    const again = await pauseChallenge(id, today(), await secondPhone(phones));
    expect(again.ok && again.challenge.pausedAt).toBe(paused.ok ? paused.challenge.pausedAt : null);

    const resumed = await resumeChallenge(id, day(7), today(), phones.client);
    expect(resumed.ok && resumed.challenge).toMatchObject({ pausedAt: null, endsOn: day(7) });

    const completed = await completeChallenge(id, phones.client);
    expect(completed.ok && completed.challenge.completedAt).toEqual(expect.any(String));

    // A challenge past its end stays open until the next start closes it.
    const lapsedId = randomUUID();
    expect((await startChallenge({ id: lapsedId, kind: 'log_days', target: 2, startsOn: day(-40), endsOn: day(-34) }, null, phones.client)).ok).toBe(true);
    const next = await startChallenge({ id: randomUUID(), ...choice }, lapsedId, phones.client);
    expect(next.ok).toBe(true);
    const lapsed = await phones.client.from('challenges').select('ended_at').eq('id', lapsedId).single();
    expect(lapsed.data?.ended_at).toEqual(expect.any(String));
  });
});
