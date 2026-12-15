/** @jest-environment node */
// supabase/functions/delete-account/__tests__/handler.test.ts
import { KeyObject } from 'node:crypto';

import type { AppleEnv } from '../../_shared/env.ts';
import type { SupabaseEnv } from '../../_shared/env.ts';
import { STORAGE_TIMEOUT_MS } from '../../_shared/photoStore.ts';
import { handleDeleteAccount, LIST_CONCURRENCY, REMOVE_CHUNK } from '../handler.ts';

const { jest } = import.meta;

const USER_ID = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const OTHER_ID = '9b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e';
const NOW = Date.parse('2026-11-09T12:00:00Z');

const ENV: SupabaseEnv = {
  supabaseUrl: 'http://supabase.test',
  anonKey: 'anon-key-test',
  serviceRoleKey: 'service-role-test',
};

const base64url = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
const token = (claims: unknown): string =>
  `${base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${base64url(JSON.stringify(claims))}.signature`;
const AUTH = `Bearer ${token({ sub: USER_ID, role: 'authenticated' })}`;

let apple: AppleEnv;

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  apple = {
    teamId: 'TEAM123456',
    keyId: 'KEY1234567',
    privateKey: KeyObject.from(pair.privateKey).export({ type: 'pkcs8', format: 'pem' }),
    clientId: 'com.example.dressingroom',
    servicesId: 'com.example.dressingroom.web',
    baseUrl: 'http://apple.test',
  };
});

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const garmentId = (n: number): string => `10000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

/** `count` garment folders under `userId/`, each holding `full.webp` and `thumb.webp`. */
function photoPaths(userId: string, count: number): string[] {
  return Array.from({ length: count }, (_, n) => [`${userId}/${garmentId(n)}/full.webp`, `${userId}/${garmentId(n)}/thumb.webp`]).flat();
}

type Step =
  | { kind: 'whoami' }
  | { kind: 'list'; prefix: string; offset: number }
  | { kind: 'remove'; paths: string[] }
  | { kind: 'token'; select: string | null }
  | { kind: 'revoke'; token: string | null; clientId: string | null }
  | { kind: 'release'; userId: unknown }
  | { kind: 'deleteUser'; id: string };

type TokenRow = { refresh_token: string; client_kind: string };

const native = (token: string): TokenRow => ({ refresh_token: token, client_kind: 'native' });
const web = (token: string): TokenRow => ({ refresh_token: token, client_kind: 'web' });

type World = {
  objects: Set<string>;
  /** Each user's `apple_tokens` rows: one per kind. */
  tokens: Map<string, TokenRow[]>;
  users: Set<string>;
  failRemoveAt?: number;
  failList?: boolean;
  /** Storage's list never answers; its calls end only when the caller aborts them. */
  hangList?: boolean;
  /** The most storage list calls in flight at once, recorded by the fake. */
  listPeak?: number;
  revoke?: () => Response | Promise<Response>;
  tokenRead?: () => Response | Promise<Response>;
  deleteUser?: () => Response | Promise<Response>;
  /** Overrides `rpc/release_household`; by default it answers `released`. */
  release?: () => Response | Promise<Response>;
  /** Overrides `GET /auth/v1/user`; by default it answers the token's user while it exists, else GoTrue's 403 user_not_found. */
  whoami?: () => Response | Promise<Response>;
};

/** Storage's `list`: the entries one level under `prefix`, folders with a null id, sorted by name and paged. */
function listEntries(objects: ReadonlySet<string>, prefix: string, limit: number, offset: number): unknown[] {
  const entries = new Map<string, boolean>();
  for (const path of objects) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length);
    const slash = rest.indexOf('/');
    entries.set(slash === -1 ? rest : rest.slice(0, slash), slash !== -1);
  }
  return [...entries]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(offset, offset + limit)
    .map(([name, folder]) => (folder ? { name, id: null, metadata: null } : { name, id: `obj-${name}`, metadata: { size: 1 } }));
}

const hrefOf = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

function fakeFetch(world: World): { fetch: typeof fetch; steps: Step[] } {
  const steps: Step[] = [];
  let removes = 0;
  let listsInFlight = 0;
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(hrefOf(input));
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? init.body : '';
    if (url.origin === ENV.supabaseUrl && url.pathname === '/auth/v1/user' && method === 'GET') {
      // The caller check goes as the caller: the user's own token with the anon key.
      expect(headers.get('authorization')).toBe(AUTH);
      expect(headers.get('apikey')).toBe('anon-key-test');
      steps.push({ kind: 'whoami' });
      if (world.whoami !== undefined) return world.whoami();
      if (!world.users.has(USER_ID)) {
        return json(403, { code: 403, error_code: 'user_not_found', msg: 'User from sub claim in JWT does not exist' });
      }
      return json(200, { id: USER_ID, aud: 'authenticated', role: 'authenticated' });
    }
    if (url.origin === ENV.supabaseUrl) {
      // Everything this function sends to Supabase goes with the service role.
      expect(headers.get('authorization')).toBe('Bearer service-role-test');
      expect(headers.get('apikey')).toBe('service-role-test');
    }
    if (url.origin === ENV.supabaseUrl && url.pathname === '/storage/v1/object/list/garments' && method === 'POST') {
      const { prefix, limit, offset } = JSON.parse(body) as { prefix: string; limit: number; offset: number };
      steps.push({ kind: 'list', prefix, offset });
      if (world.failList === true) return json(500, { error: 'boom' });
      if (world.hangList === true) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        });
      }
      listsInFlight += 1;
      world.listPeak = Math.max(world.listPeak ?? 0, listsInFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      listsInFlight -= 1;
      return json(200, listEntries(world.objects, prefix, limit, offset));
    }
    if (url.origin === ENV.supabaseUrl && url.pathname === '/storage/v1/object/garments' && method === 'DELETE') {
      const { prefixes } = JSON.parse(body) as { prefixes: string[] };
      steps.push({ kind: 'remove', paths: prefixes });
      removes += 1;
      if (world.failRemoveAt === removes) return Promise.reject(new TypeError('network dropped'));
      for (const path of prefixes) world.objects.delete(path);
      return json(200, prefixes.map((name) => ({ name })));
    }
    if (url.origin === ENV.supabaseUrl && url.pathname === '/rest/v1/apple_tokens' && method === 'GET') {
      steps.push({ kind: 'token', select: url.searchParams.get('select') });
      if (world.tokenRead !== undefined) return world.tokenRead();
      const userId = url.searchParams.get('user_id')?.replace(/^eq\./, '') ?? '';
      return json(200, world.tokens.get(userId) ?? []);
    }
    if (url.origin === 'http://apple.test' && url.pathname === '/auth/revoke' && method === 'POST') {
      const form = new URLSearchParams(body);
      steps.push({ kind: 'revoke', token: form.get('token'), clientId: form.get('client_id') });
      return (world.revoke ?? (() => new Response(null, { status: 200 })))();
    }
    if (url.origin === ENV.supabaseUrl && url.pathname === '/rest/v1/rpc/release_household' && method === 'POST') {
      steps.push({ kind: 'release', userId: (JSON.parse(body) as { p_user_id?: unknown }).p_user_id });
      return (world.release ?? (() => json(200, 'released')))();
    }
    if (url.origin === ENV.supabaseUrl && url.pathname.startsWith('/auth/v1/admin/users/') && method === 'DELETE') {
      const id = url.pathname.slice('/auth/v1/admin/users/'.length);
      steps.push({ kind: 'deleteUser', id });
      if (world.deleteUser !== undefined) return world.deleteUser();
      if (!world.users.delete(id)) return json(404, { code: 404, error_code: 'user_not_found', msg: 'User not found' });
      // The auth user's rows cascade away with it.
      world.tokens.delete(id);
      return json(200, {});
    }
    throw new Error(`unexpected request ${method} ${url.href}`);
  }) as typeof fetch;
  return { fetch: fetchFn, steps };
}

function world(overrides: Partial<World> = {}): World {
  return {
    objects: new Set([...photoPaths(USER_ID, 3), ...photoPaths(OTHER_ID, 2)]),
    tokens: new Map([
      [USER_ID, [native('refresh-user')]],
      [OTHER_ID, [native('refresh-other')]],
    ]),
    users: new Set([USER_ID, OTHER_ID]),
    ...overrides,
  };
}

function request(init: { method?: string; auth?: string | null } = {}): Request {
  const headers = new Headers();
  const header = init.auth === undefined ? AUTH : init.auth;
  if (header !== null) headers.set('authorization', header);
  return new Request('http://functions.test/delete-account', { method: init.method ?? 'POST', headers });
}

let infoSpy: jest.SpiedFunction<typeof console.info>;

beforeEach(() => {
  infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
  infoSpy.mockRestore();
});

const kinds = (steps: readonly Step[]): string[] => steps.map((step) => step.kind);
const removed = (steps: readonly Step[]): string[] => steps.flatMap((step) => (step.kind === 'remove' ? step.paths : []));
/** The steps up to the user deletion: step 1's sweep, before the final one. */
const untilDeletion = (steps: readonly Step[]): Step[] => steps.slice(0, steps.findIndex((step) => step.kind === 'deleteUser'));
const loggedLines = (): string => infoSpy.mock.calls.map((args) => args.map(String).join(' ')).join('\n');

describe('delete-account', () => {
  test('removes every object under the caller, revokes Apple, then deletes the user, in that order', async () => {
    const state = world();
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(removed(steps).sort()).toEqual(photoPaths(USER_ID, 3).sort());
    expect([...state.objects].sort()).toEqual(photoPaths(OTHER_ID, 2).sort());

    const order = kinds(steps).filter((kind) => kind !== 'list');
    expect(order).toEqual(['whoami', 'remove', 'token', 'revoke', 'release', 'deleteUser']);
    // The household is handed on (or dissolved) and borrowed pieces come back before the auth user goes.
    expect(steps.find((step) => step.kind === 'release')).toEqual({ kind: 'release', userId: USER_ID });
    expect(steps[0]).toEqual({ kind: 'whoami' });
    const sweep = untilDeletion(steps);
    expect(sweep.findLastIndex((step) => step.kind === 'list')).toBeLessThan(sweep.findIndex((step) => step.kind === 'remove'));
    expect(steps.find((step) => step.kind === 'token')).toEqual({ kind: 'token', select: 'refresh_token,client_kind' });
    expect(steps.find((step) => step.kind === 'revoke')).toEqual({
      kind: 'revoke',
      token: 'refresh-user',
      clientId: 'com.example.dressingroom',
    });
    expect(steps.find((step) => step.kind === 'deleteUser')).toEqual({ kind: 'deleteUser', id: USER_ID });
    expect(state.users.has(USER_ID)).toBe(false);
    expect(state.users.has(OTHER_ID)).toBe(true);
  });

  test('removes the diary outfit photos too, two folders down under {uid}/wears/', async () => {
    const wearId = '7c6b5a49-3827-4615-8a4b-3c2d1e0f9a8b';
    const outfit = [`${USER_ID}/wears/${wearId}/full.webp`, `${USER_ID}/wears/${wearId}/thumb.webp`];
    const state = world({ objects: new Set([...photoPaths(USER_ID, 2), ...outfit, ...photoPaths(OTHER_ID, 2)]) });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    expect(removed(steps).sort()).toEqual([...photoPaths(USER_ID, 2), ...outfit].sort());
    expect([...state.objects].sort()).toEqual(photoPaths(OTHER_ID, 2).sort());
  });

  test('removes the wishlist photos too, under {uid}/wishlist/', async () => {
    const itemId = '6f2e3d4c-5b6a-4798-8b1c-2d3e4f5a6b7c';
    const saved = [`${USER_ID}/wishlist/${itemId}/full.webp`, `${USER_ID}/wishlist/${itemId}/thumb.webp`];
    const state = world({ objects: new Set([...photoPaths(USER_ID, 1), ...saved, ...photoPaths(OTHER_ID, 1)]) });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    expect(removed(steps).sort()).toEqual([...photoPaths(USER_ID, 1), ...saved].sort());
    expect([...state.objects].sort()).toEqual(photoPaths(OTHER_ID, 1).sort());
  });

  test('lists every page and removes in chunks of 1000 when there are more than 1000 objects', async () => {
    // 1001 garment folders → two pages of the user folder and the empty one that ends it, and 2002
    // objects → three remove calls.
    const state = world({ objects: new Set([...photoPaths(USER_ID, 1001), ...photoPaths(OTHER_ID, 2)]) });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    expect(REMOVE_CHUNK).toBe(1000);
    const userFolderPages = untilDeletion(steps).filter((step) => step.kind === 'list' && step.prefix === `${USER_ID}/`);
    expect(userFolderPages.map((step) => (step.kind === 'list' ? step.offset : -1))).toEqual([0, 1000, 1001]);
    const chunks = steps.flatMap((step) => (step.kind === 'remove' ? [step.paths.length] : []));
    expect(chunks).toEqual([1000, 1000, 2]);
    expect(removed(steps)).toHaveLength(2002);
    expect([...state.objects].filter((path) => path.startsWith(`${USER_ID}/`))).toEqual([]);
    expect(removed(steps).every((path) => path.startsWith(`${USER_ID}/`))).toBe(true);
  });

  test.each([
    ['Apple refuses the revoke', { revoke: () => json(400, { error: 'invalid_client' }) }],
    ['Apple is unreachable', { revoke: () => Promise.reject(new TypeError('fetch failed')) }],
    ['the token row cannot be read', { tokenRead: () => json(500, { message: 'boom' }) }],
  ] satisfies [string, Partial<World>][])('still deletes the user when %s', async (_name, overrides) => {
    const state = world(overrides);
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(kinds(steps).filter((kind) => kind !== 'list').at(-1)).toBe('deleteUser');
    expect(state.users.has(USER_ID)).toBe(false);
  });

  test('revokes a token from Android\'s web sign-in with the Services ID, the client id that issued it', async () => {
    const state = world({ tokens: new Map([[USER_ID, [web('refresh-user')]]]) });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(steps.find((step) => step.kind === 'revoke')).toEqual({
      kind: 'revoke',
      token: 'refresh-user',
      clientId: 'com.example.dressingroom.web',
    });
    expect(loggedLines()).toContain('"revoke":"revoked"');
  });

  test('never revokes a web token with the bundle id: without a Services ID it reports revoke_failed and still deletes', async () => {
    const state = world({ tokens: new Map([[USER_ID, [web('refresh-user')]]]) });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), {
      env: ENV,
      apple: { ...apple, servicesId: null },
      fetch: fetchFn,
      now: () => NOW,
    });

    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(kinds(steps)).not.toContain('revoke');
    expect(loggedLines()).toContain('"revoke":"revoke_failed"');
    expect(state.users.has(USER_ID)).toBe(false);
  });

  test('revokes every token the user has, each with the client id that issued it', async () => {
    const state = world({ tokens: new Map([[USER_ID, [native('refresh-ios'), web('refresh-android')]]]) });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(steps.filter((step) => step.kind === 'revoke')).toEqual([
      { kind: 'revoke', token: 'refresh-ios', clientId: 'com.example.dressingroom' },
      { kind: 'revoke', token: 'refresh-android', clientId: 'com.example.dressingroom.web' },
    ]);
    expect(loggedLines()).toContain('"revoke":"revoked"');
    expect(kinds(steps).filter((kind) => kind !== 'list').at(-1)).toBe('deleteUser');
  });

  test('one token that cannot be revoked stops neither the others nor the deletion', async () => {
    const state = world({ tokens: new Map([[USER_ID, [web('refresh-android'), native('refresh-ios')]]]) });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), {
      env: ENV,
      apple: { ...apple, servicesId: null },
      fetch: fetchFn,
      now: () => NOW,
    });

    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(steps.filter((step) => step.kind === 'revoke')).toEqual([
      { kind: 'revoke', token: 'refresh-ios', clientId: 'com.example.dressingroom' },
    ]);
    expect(loggedLines()).toContain('"revoke":"revoke_failed"');
    expect(state.users.has(USER_ID)).toBe(false);
  });

  test('Apple refusing one revoke still tries the next', async () => {
    const state = world({
      tokens: new Map([[USER_ID, [native('refresh-ios'), web('refresh-android')]]]),
      revoke: () => json(400, { error: 'invalid_grant' }),
    });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(steps.flatMap((step) => (step.kind === 'revoke' ? [step.token] : []))).toEqual([
      'refresh-ios',
      'refresh-android',
    ]);
    expect(loggedLines()).toContain('"revoke":"revoke_failed"');
    expect(state.users.has(USER_ID)).toBe(false);
  });

  test('reads an unknown client kind as native', async () => {
    const state = world({ tokens: new Map([[USER_ID, [{ refresh_token: 'refresh-user', client_kind: 'something-else' }]]]) });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(steps.find((step) => step.kind === 'revoke')).toMatchObject({ clientId: 'com.example.dressingroom' });
  });

  test('skips the revoke when the user has no Apple token, and when the Apple env is missing', async () => {
    const noToken = world({ tokens: new Map() });
    const first = fakeFetch(noToken);
    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: first.fetch, now: () => NOW });
    expect(response.status).toBe(200);
    expect(kinds(first.steps)).not.toContain('revoke');

    const noApple = world();
    const second = fakeFetch(noApple);
    const skipped = await handleDeleteAccount(request(), { env: ENV, apple: null, fetch: second.fetch, now: () => NOW });
    expect(skipped.status).toBe(200);
    expect(kinds(second.steps)).not.toContain('token');
    expect(kinds(second.steps)).not.toContain('revoke');
    expect(noApple.users.has(USER_ID)).toBe(false);
  });

  test('a retry after the user is already gone answers deleted', async () => {
    const state = world();
    const first = fakeFetch(state);
    await handleDeleteAccount(request(), { env: ENV, apple, fetch: first.fetch, now: () => NOW });
    expect(state.users.has(USER_ID)).toBe(false);

    const retry = fakeFetch(state);
    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: retry.fetch, now: () => NOW });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'deleted' });
    // The caller check finds the user gone: only the caller's (now empty) folder is listed again.
    expect(kinds(retry.steps)).toEqual(['whoami', 'list']);
    expect(retry.steps).toContainEqual({ kind: 'list', prefix: `${USER_ID}/`, offset: 0 });
  });

  test('a retry after a lost answer sweeps the photos uploaded meanwhile, and only the caller\'s', async () => {
    const state = world();
    await handleDeleteAccount(request(), { env: ENV, apple, fetch: fakeFetch(state).fetch, now: () => NOW });
    // The app's upload queue landed one more photo after the first attempt listed storage.
    const late = `${USER_ID}/${garmentId(40)}/full.webp`;
    state.objects.add(late);

    const retry = fakeFetch(state);
    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: retry.fetch, now: () => NOW });

    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(removed(retry.steps)).toEqual([late]);
    expect([...state.objects].every((path) => path.startsWith(`${OTHER_ID}/`))).toBe(true);
    expect(state.objects.size).toBe(4);
    expect(kinds(retry.steps)).not.toContain('revoke');
    expect(kinds(retry.steps)).not.toContain('deleteUser');
  });

  test('a failed sweep after the user is gone answers 500, so the app retries', async () => {
    const state = world({ users: new Set([OTHER_ID]), failList: true });
    const { fetch: fetchFn } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(500);
  });

  test('a 404 from the user deletion (a concurrent attempt won) sweeps the folder again and answers deleted', async () => {
    const late = `${USER_ID}/${garmentId(41)}/thumb.webp`;
    const state: World = world({
      deleteUser: () => {
        state.users.delete(USER_ID);
        state.objects.add(late);
        return json(404, { code: 404, error_code: 'user_not_found', msg: 'User not found' });
      },
    });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(state.objects.has(late)).toBe(false);
    // The second sweep lists the caller's root and the late garment's folder, each until an empty
    // page, then removes.
    expect(kinds(steps).slice(kinds(steps).indexOf('deleteUser'))).toEqual(['deleteUser', 'list', 'list', 'list', 'list', 'remove']);
  });

  test('sweeps the folder once more after deleting the user, removing a photo uploaded meanwhile', async () => {
    // Another device (or a still-valid token) uploads after step 1's listing, before the user is gone.
    const late = `${USER_ID}/${garmentId(42)}/full.webp`;
    const state: World = world({
      deleteUser: () => {
        state.objects.add(late);
        state.users.delete(USER_ID);
        state.tokens.delete(USER_ID);
        return json(200, {});
      },
    });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(state.objects.has(late)).toBe(false);
    expect([...state.objects].every((path) => path.startsWith(`${OTHER_ID}/`))).toBe(true);
    expect(kinds(steps).slice(kinds(steps).indexOf('deleteUser'))).toEqual(['deleteUser', 'list', 'list', 'list', 'list', 'remove']);
  });

  test('a failed sweep after deleting the user still answers deleted', async () => {
    const state: World = world({
      deleteUser: () => {
        state.users.delete(USER_ID);
        state.failList = true;
        return json(200, {});
      },
    });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(kinds(steps).slice(kinds(steps).indexOf('deleteUser'))).toEqual(['deleteUser', 'list']);
  });

  test.each([
    ['GoTrue’s 403 user_not_found', () => json(403, { code: 403, error_code: 'user_not_found', msg: 'gone' })],
    ['a 404 with user_not_found', () => json(404, { code: 404, error_code: 'user_not_found', msg: 'User not found' })],
  ])('answers deleted after sweeping only the caller\'s folder when the caller check gives %s', async (_name, whoami) => {
    const state = world({ whoami });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(kinds(steps)).not.toContain('token');
    expect(kinds(steps)).not.toContain('revoke');
    expect(kinds(steps)).not.toContain('deleteUser');
    // The other user's 4 photos stay; the caller's 6 are swept.
    expect(state.objects.size).toBe(4);
    expect([...state.objects].every((path) => path.startsWith(`${OTHER_ID}/`))).toBe(true);
  });

  test.each([
    ['answers 500', () => json(500, { msg: 'boom' })],
    ['answers a bare 404 (a misrouted gateway)', () => json(404, { message: 'no Route matched with those values' })],
    ['answers 403 for another reason', () => json(403, { code: 403, error_code: 'session_not_found', msg: 'no session' })],
    ['is unreachable', () => Promise.reject(new TypeError('fetch failed'))],
    ['names another user', () => json(200, { id: OTHER_ID })],
    ['answers something that is not a user', () => json(200, { nope: true })],
  ] satisfies [string, () => Response | Promise<Response>][])(
    'answers 500 and deletes nothing when the caller check %s',
    async (_name, whoami) => {
      const state = world({ whoami });
      const { fetch: fetchFn, steps } = fakeFetch(state);

      const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: 'internal' });
      expect(kinds(steps)).toEqual(['whoami']);
      expect(state.users.has(USER_ID)).toBe(true);
      expect(state.objects.size).toBe(10);
    },
  );

  test('lists the garment folders a few at a time, all before the first removal', async () => {
    const state = world({ objects: new Set([...photoPaths(USER_ID, 40), ...photoPaths(OTHER_ID, 2)]) });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    expect(LIST_CONCURRENCY).toBe(5);
    expect(state.listPeak).toBeGreaterThan(1);
    expect(state.listPeak).toBeLessThanOrEqual(LIST_CONCURRENCY);
    const sweep = untilDeletion(steps);
    // The root and 40 garment folders, each with the empty page that ends it.
    expect(sweep.filter((step) => step.kind === 'list')).toHaveLength(82);
    expect(sweep.findLastIndex((step) => step.kind === 'list')).toBeLessThan(sweep.findIndex((step) => step.kind === 'remove'));
    expect(removed(steps)).toHaveLength(80);
  });

  test('a network drop during removal keeps the user, and a retry finishes the job', async () => {
    const state = world({ objects: new Set([...photoPaths(USER_ID, 600), ...photoPaths(OTHER_ID, 2)]), failRemoveAt: 2 });
    const first = fakeFetch(state);

    const failed = await handleDeleteAccount(request(), { env: ENV, apple, fetch: first.fetch, now: () => NOW });

    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ error: 'internal' });
    expect(kinds(first.steps)).not.toContain('revoke');
    expect(kinds(first.steps)).not.toContain('deleteUser');
    expect(state.users.has(USER_ID)).toBe(true);
    expect([...state.objects].filter((path) => path.startsWith(`${USER_ID}/`))).toHaveLength(200);

    delete state.failRemoveAt;
    const retry = fakeFetch(state);
    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: retry.fetch, now: () => NOW });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'deleted' });
    expect(removed(retry.steps)).toHaveLength(200);
    expect(kinds(retry.steps).filter((kind) => kind !== 'list')).toEqual(['whoami', 'remove', 'token', 'revoke', 'release', 'deleteUser']);
    expect(state.users.has(USER_ID)).toBe(false);
  });

  test('a failed listing deletes nothing and answers 500', async () => {
    const state = world({ failList: true });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(500);
    expect(kinds(steps)).toEqual(['whoami', 'list']);
    expect(state.users.has(USER_ID)).toBe(true);
  });

  test('a Storage listing that never answers ends at STORAGE_TIMEOUT_MS with a 500, deleting nothing', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    try {
      const state = world({ hangList: true });
      const { fetch: fetchFn, steps } = fakeFetch(state);
      let settled = false;
      const pending = handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW }).finally(() => {
        settled = true;
      });

      await jest.advanceTimersByTimeAsync(STORAGE_TIMEOUT_MS - 1);
      expect(settled).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      const response = await pending;

      expect(STORAGE_TIMEOUT_MS).toBe(10_000);
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: 'internal' });
      expect(kinds(steps)).toEqual(['whoami', 'list']);
      expect(state.users.has(USER_ID)).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a failed household release answers 500 and keeps the user, so the app can retry', async () => {
    const state = world({ release: () => json(500, { message: 'boom' }) });
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(500);
    expect(kinds(steps)).not.toContain('deleteUser');
    expect(state.users.has(USER_ID)).toBe(true);
  });

  test('a user outside any household is released as not_member and deleted', async () => {
    const state = world({ release: () => json(200, 'not_member') });
    const { fetch: fetchFn } = fakeFetch(state);

    expect((await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW })).status).toBe(200);
    expect(state.users.has(USER_ID)).toBe(false);
  });

  test('a failed user deletion answers 500, so the app can retry', async () => {
    const state = world({ deleteUser: () => json(500, { msg: 'boom' }) });
    const { fetch: fetchFn } = fakeFetch(state);

    const response = await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'internal' });
  });

  test('answers 401 without a user token and 405 for another method, touching nothing', async () => {
    const state = world();
    const { fetch: fetchFn, steps } = fakeFetch(state);

    const anon = await handleDeleteAccount(request({ auth: `Bearer ${token({ role: 'anon' })}` }), { env: ENV, apple, fetch: fetchFn });
    expect(anon.status).toBe(401);
    const missing = await handleDeleteAccount(request({ auth: null }), { env: ENV, apple, fetch: fetchFn });
    expect(missing.status).toBe(401);
    const get = await handleDeleteAccount(request({ method: 'GET' }), { env: ENV, apple, fetch: fetchFn });
    expect(get.status).toBe(405);
    expect(steps).toHaveLength(0);
  });

  test('logs only outcome words, never the token or the user id', async () => {
    const { fetch: fetchFn } = fakeFetch(world());

    await handleDeleteAccount(request(), { env: ENV, apple, fetch: fetchFn, now: () => NOW });

    const logged = infoSpy.mock.calls.map((args) => args.map(String).join(' ')).join('\n');
    expect(logged).toContain('deleted');
    expect(logged).not.toContain('refresh-user');
    expect(logged).not.toContain(USER_ID);
  });
});
