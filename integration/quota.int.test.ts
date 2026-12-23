// integration/quota.int.test.ts
//
// The stored limits on the local stack: the service role spends through the 3-argument
// `consume_quota`, and each user reads only their own uses with `quota_status` (`fetchQuotaStatus`).

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import type { Database } from '../src/lib/database.types';
import { fetchQuotaStatus } from '../src/quota/quotaClient';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, serviceClient, uniqueEmail } from './helpers';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;
type User = { id: string; client: Client };

const PASSWORD = 'Password123!';
const today = (): string => new Date().toISOString().slice(0, 10);
const nextUtcMidnight = (): number => Date.parse(`${today()}T00:00:00Z`) + 24 * 60 * 60 * 1000;

const users: User[] = [];

async function signedInUser(label: string): Promise<User> {
  const email = uniqueEmail(label);
  const id = await createUser(email, PASSWORD);
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  const user = { id, client };
  users.push(user);
  return user;
}

async function spend(userId: string, kind: Database['public']['Enums']['quota_kind'], day: string | null): Promise<boolean | null> {
  // No day is how extraction calls it: the generated type has no null, so the key is left out.
  const { data, error } = await serviceClient().rpc('consume_quota', { p_user_id: userId, p_kind: kind, ...(day === null ? {} : { p_day: day }) });
  expect(error).toBeNull();
  return data;
}

afterAll(async () => {
  await Promise.all(users.map((user) => deleteUser(user.id)));
});

test('each user reads their own uses on their local day against the stored limits', async () => {
  const userA = await signedInUser('quota-a');
  const userB = await signedInUser('quota-b');
  expect(await spend(userA.id, 'stylist', today())).toBe(true);
  expect(await spend(userA.id, 'stylist', today())).toBe(true);
  expect(await spend(userA.id, 'extraction', null)).toBe(true);

  const statusA = await fetchQuotaStatus(today(), userA.client);
  expect(statusA.get('stylist')).toEqual({ used: 2, limit: 20, resetsAt: null });
  expect(statusA.get('buy_check')).toEqual({ used: 0, limit: 5, resetsAt: null });
  expect(statusA.get('extraction')?.used).toBe(1);
  expect(Date.parse(statusA.get('extraction')?.resetsAt ?? '')).toBe(nextUtcMidnight());
  expect(statusA.get('poll')).toEqual({ used: 0, limit: 5, resetsAt: null });
  expect([...statusA.keys()].sort()).toEqual(['buy_check', 'detection', 'extraction', 'for_you', 'link_import', 'lucky', 'poll', 'rating', 'resale_draft', 'stylist', 'trip']);

  const statusB = await fetchQuotaStatus(today(), userB.client);
  expect(statusB.get('stylist')).toEqual({ used: 0, limit: 20, resetsAt: null });
});

test('the stored limit refuses the next use, and a client can neither spend nor read the limits', async () => {
  const user = await signedInUser('quota-limit');
  for (let used = 0; used < 5; used += 1) expect(await spend(user.id, 'trip', today())).toBe(true);
  expect(await spend(user.id, 'trip', today())).toBe(false);
  expect((await fetchQuotaStatus(today(), user.client)).get('trip')).toEqual({ used: 5, limit: 5, resetsAt: null });

  const ownSpend = await user.client.rpc('consume_quota', { p_user_id: user.id, p_kind: 'trip', p_day: today() });
  expect(ownSpend.error?.code).toBe('42501');
  const limits = await user.client.from('quota_limits').select('kind');
  expect(limits.error?.code).toBe('42501');
  await expect(fetchQuotaStatus(today(), anonClient())).rejects.toBeTruthy();
});
