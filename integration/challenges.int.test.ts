// integration/challenges.int.test.ts
//
// Personal challenges on the local stack: the column grants and RLS between two users, and the one open
// challenge per user that the partial unique index holds. Needs `pnpm db:start` and the local env.

import { randomUUID } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import type { Database } from '../src/lib/database.types';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, uniqueEmail } from './helpers';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;

const PASSWORD = 'Password123!';

let owner: { id: string; client: Client };
let other: { id: string; client: Client };

async function signedInUser(label: string): Promise<{ id: string; client: Client }> {
  const email = uniqueEmail(label);
  const id = await createUser(email, PASSWORD);
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  return { id, client };
}

const week = { kind: 'log_days', target: 4, starts_on: '2026-12-14', ends_on: '2026-12-20' } as const;

beforeAll(async () => {
  owner = await signedInUser('challenges-owner');
  other = await signedInUser('challenges-other');
});

afterAll(async () => {
  await deleteUser(owner.id);
  await deleteUser(other.id);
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

  const resumed = await owner.client.from('challenges').update({ paused_at: null, ends_on: '2026-12-23' }).eq('id', id).select('paused_at, ends_on').single();
  expect(resumed.data).toEqual({ paused_at: null, ends_on: '2026-12-23' });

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
  const start = await owner.client.from('challenges').update({ starts_on: '2026-12-01' }).eq('user_id', owner.id);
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
