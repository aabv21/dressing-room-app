// integration/linkImport.int.test.ts
//
// `import-link` on the local stack's Edge Runtime: the caller check, the refusals before any network
// use, the DNS check through the runtime's real `Deno.resolveDns`, a real page fetch and parse, and the
// `link_import` quota as `quota_status` reports it. A fixture-server happy path would need an http or
// private-address allowance the guard refuses by design (docs/testing.md#integration).
//
// Needs the Edge Runtime (`pnpm db:start`, restarted after adding a function) and public DNS and web
// access: `127.0.0.1.sslip.io` resolves to loopback, and `example.com` is IANA's stable test page.

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import type { Database } from '../src/lib/database.types';
import { fetchQuotaStatus } from '../src/quota/quotaClient';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, serviceClient, uniqueEmail } from './helpers';

loadIntegrationEnv();

type Client = SupabaseClient<Database>;

const PASSWORD = 'Password123!';
const FUNCTION_TIMEOUT_MS = 60_000;

let userId: string;
let client: Client;

const today = (): string => new Date().toISOString().slice(0, 10);

type Invoked = { status: number | undefined; body: unknown };

async function invoke(as: Client, url: string): Promise<Invoked> {
  const result = await as.functions.invoke<unknown>('import-link', { body: { url, date: today() } });
  const { response } = result;
  if (result.error === null) return { status: response?.status, body: result.data };
  const failed = response?.clone();
  return { status: failed?.status, body: failed === undefined ? null : ((await failed.json()) as unknown) };
}

async function spent(): Promise<number> {
  const { data, error } = await serviceClient().from('usage_counters').select('count').eq('user_id', userId).eq('kind', 'link_import');
  expect(error).toBeNull();
  return (data ?? []).reduce((sum, row) => sum + row.count, 0);
}

beforeAll(async () => {
  const email = uniqueEmail('link-import-user');
  userId = await createUser(email, PASSWORD);
  client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
});

afterAll(async () => {
  await deleteUser(userId);
});

describe('import-link', () => {
  test(
    'without a signed-in caller the function answers 401',
    async () => {
      expect((await invoke(anonClient(), 'https://example.com/')).status).toBe(401);
    },
    FUNCTION_TIMEOUT_MS,
  );

  test.each(['http://example.com/', 'https://127.0.0.1/', 'https://localhost/', 'https://[::1]/', 'https://example.com:8443/'])(
    '%s is blocked before any network use, and spends nothing',
    async (url) => {
      expect(await invoke(client, url)).toEqual({ status: 200, body: { kind: 'failed', reason: 'blocked', product: null } });
      expect(await spent()).toBe(0);
    },
    FUNCTION_TIMEOUT_MS,
  );

  test(
    'a public name that resolves to loopback is blocked by the runtime\'s DNS check, after spending one use',
    async () => {
      expect(await invoke(client, 'https://127.0.0.1.sslip.io/')).toEqual({ status: 200, body: { kind: 'failed', reason: 'blocked', product: null } });
      expect(await spent()).toBe(1);
    },
    FUNCTION_TIMEOUT_MS,
  );

  test(
    'a real page is fetched and read: example.com has a title and no image',
    async () => {
      expect(await invoke(client, 'https://example.com/')).toEqual({
        status: 200,
        body: { kind: 'failed', reason: 'no_image', product: { sourceUrl: 'https://example.com/', name: 'Example Domain' } },
      });
      expect(await spent()).toBe(2);
    },
    FUNCTION_TIMEOUT_MS,
  );

  test(
    'the twenty-first link of the day is 429, and quota_status says 20 of 20 are used',
    async () => {
      const raised = await serviceClient().from('usage_counters').update({ count: 19 }).eq('user_id', userId).eq('kind', 'link_import');
      expect(raised.error).toBeNull();

      expect((await invoke(client, 'https://127.0.0.1.sslip.io/')).status).toBe(200);
      expect(await invoke(client, 'https://example.com/')).toEqual({ status: 429, body: { error: 'over_quota' } });

      const status = await fetchQuotaStatus(today(), client);
      expect(status.get('link_import')).toEqual({ used: 20, limit: 20, resetsAt: null });
    },
    FUNCTION_TIMEOUT_MS,
  );
});
