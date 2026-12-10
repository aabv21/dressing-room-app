// integration/clientErrors.int.test.ts
//
// `report_client_error` through the API: anon and a signed-in user can report, nobody can read the
// tables back, the row carries the caller's id (or none), and a 21st report in an hour adds nothing
// but a drop count.

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import type { Database } from '../src/lib/database.types';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, serviceClient, uniqueEmail } from './helpers';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;

const PASSWORD = 'Password123!';
// Anon rows have no user to cascade from, so they're found and deleted by this prefix.
const ANON_PREFIX = 'int-client-errors-anon';

let userId: string;
let signedIn: Client;

beforeAll(async () => {
  const email = uniqueEmail('client-errors');
  userId = await createUser(email, PASSWORD);
  signedIn = anonClient();
  expect(await signInWithEmail(email, PASSWORD, signedIn)).toEqual({ ok: true });
});

afterAll(async () => {
  await serviceClient().from('client_errors').delete().like('message', `${ANON_PREFIX}%`);
  await deleteUser(userId);
});

async function rowsOf(user: string | null): Promise<{ message: string; user_id: string | null; platform: string | null }[]> {
  const query = serviceClient().from('client_errors').select('message, user_id, platform');
  const { data, error } = await (user === null ? query.is('user_id', null).like('message', `${ANON_PREFIX}%`) : query.eq('user_id', user));
  expect(error).toBeNull();
  return data ?? [];
}

test('a signed-in report is stored with the caller id and answers nothing', async () => {
  const { data, error } = await signedIn.rpc('report_client_error', {
    p_message: 'TypeError: x is undefined',
    p_stack: 'at Today (index.bundle:1:2)',
    p_route: '/',
    p_app_version: '1.2.0',
    p_platform: 'android 35',
  });

  expect(error).toBeNull();
  expect(data).toBeNull();
  expect(await rowsOf(userId)).toEqual([{ message: 'TypeError: x is undefined', user_id: userId, platform: 'android 35' }]);
});

test('a signed-out report is stored without a user', async () => {
  const { error } = await anonClient().rpc('report_client_error', { p_message: `${ANON_PREFIX}: crash on Welcome` });

  expect(error).toBeNull();
  expect(await rowsOf(null)).toEqual([{ message: `${ANON_PREFIX}: crash on Welcome`, user_id: null, platform: null }]);
});

test('no client can read the reports or the drop counts back', async () => {
  for (const client of [signedIn, anonClient()]) {
    for (const table of ['client_errors', 'client_error_drops'] as const) {
      const { data, error } = await client.from(table).select('*');
      expect(data).toBeNull();
      expect(error?.code).toBe('42501');
    }
  }
});

test('a 21st report in an hour is dropped without an error', async () => {
  // The first test stored one; 19 more reach the limit.
  for (let i = 0; i < 19; i += 1) {
    expect((await signedIn.rpc('report_client_error', { p_message: `burst ${String(i)}` })).error).toBeNull();
  }
  const { error } = await signedIn.rpc('report_client_error', { p_message: 'one too many' });

  expect(error).toBeNull();
  const messages = (await rowsOf(userId)).map((row) => row.message);
  expect(messages).toHaveLength(20);
  expect(messages).not.toContain('one too many');

  // Counted for the owner; the hour row may hold other runs' drops too.
  const { data: drops } = await serviceClient()
    .from('client_error_drops')
    .select('count')
    .eq('reason', 'user_cap')
    .gte('hour', new Date(Date.now() - 3_600_000).toISOString());
  expect((drops ?? []).reduce((sum, row) => sum + row.count, 0)).toBeGreaterThanOrEqual(1);
});
