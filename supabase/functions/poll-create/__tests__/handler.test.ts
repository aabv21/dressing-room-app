/** @jest-environment node */
// supabase/functions/poll-create/__tests__/handler.test.ts
import { createHash } from 'node:crypto';

import type { ServiceEnv } from '../../_shared/env.ts';
import { handlePollCreate } from '../handler.ts';

const { jest } = import.meta;

const USER_ID = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const POLL_ID = '50000000-0000-4000-8000-000000000001';
const TODAY = '2026-12-14';
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv';
const EXPIRES_AT = '2026-12-15T15:00:00+00:00';

const ENV: ServiceEnv = { supabaseUrl: 'http://supabase.test', serviceRoleKey: 'service-role-test' };

const base64url = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
const AUTH = `Bearer ${base64url('{"alg":"HS256","typ":"JWT"}')}.${base64url(JSON.stringify({ sub: USER_ID, role: 'authenticated' }))}.signature`;

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const listing = (names: readonly string[]): Response => json(200, names.map((name) => ({ name, id: `obj-${name}`, metadata: { size: 1 } })));

type Route = 'config' | 'list' | 'quota' | 'create' | 'other';
type Call = { route: Route; url: URL; body: string; headers: Headers };
type World = Record<Exclude<Route, 'other'>, () => Response>;

function routeOf(url: URL): Route {
  if (url.pathname === '/rest/v1/rpc/public_app_config') return 'config';
  if (url.pathname === '/storage/v1/object/list/garments') return 'list';
  if (url.pathname === '/rest/v1/rpc/consume_quota') return 'quota';
  if (url.pathname === '/rest/v1/rpc/create_poll') return 'create';
  return 'other';
}

function world(overrides: Partial<World> = {}): { calls: Call[]; fetch: typeof fetch } {
  const answers: World = {
    config: () => json(200, { polls: true, captcha_site_key: null }),
    list: () => listing(['1.webp', '2.webp']),
    quota: () => json(200, true),
    create: () => json(200, { id: POLL_ID, expires_at: EXPIRES_AT }),
    ...overrides,
  };
  const calls: Call[] = [];
  let listed = false;
  const fakeFetch: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const route = routeOf(url);
    calls.push({ route, url, body: typeof init?.body === 'string' ? init.body : '', headers: new Headers(init?.headers) });
    if (route === 'other') return Promise.reject(new Error(`unexpected ${url.href}`));
    // Storage pages a listing until an empty page.
    if (route === 'list') {
      const page = listed ? json(200, []) : answers.list();
      listed = !listed;
      return Promise.resolve(page);
    }
    return Promise.resolve(new Map(Object.entries(answers)).get(route)?.() ?? json(500, {}));
  };
  return { calls, fetch: fakeFetch };
}

const BODY = { pollId: POLL_ID, question: 'which_one', options: 2, hours: 24, day: TODAY };

function post(body: unknown = BODY, auth: string | null = AUTH, method = 'POST'): Request {
  return new Request('http://functions.test/poll-create', {
    method,
    headers: { 'content-type': 'application/json', ...(auth === null ? {} : { authorization: auth }) },
    ...(method === 'GET' ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

const routes = (calls: readonly Call[]): Route[] => [...new Set(calls.map(({ route }) => route))];
const create = (body: unknown = BODY, overrides: Partial<World> = {}) => {
  const { calls, fetch } = world(overrides);
  return { calls, response: handlePollCreate(post(body), { env: ENV, fetch, newToken: () => TOKEN }) };
};

let info: jest.SpiedFunction<typeof console.info>;
beforeEach(() => {
  info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  info.mockRestore();
});

describe('poll-create', () => {
  test('checks the flag and the uploaded images, spends one poll use, then stores only the hash and answers the token', async () => {
    const { calls, response } = create();
    const answer = await response;
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ pollId: POLL_ID, token: TOKEN, expiresAt: EXPIRES_AT });
    expect(routes(calls)).toEqual(['config', 'list', 'quota', 'create']);
    expect(JSON.parse(calls.find(({ route }) => route === 'list')?.body ?? '')).toMatchObject({ prefix: `${USER_ID}/polls/${POLL_ID}/` });
    expect(JSON.parse(calls.find(({ route }) => route === 'quota')?.body ?? '')).toEqual({ p_user_id: USER_ID, p_kind: 'poll', p_day: TODAY });
    expect(JSON.parse(calls.find(({ route }) => route === 'create')?.body ?? '')).toEqual({
      p_id: POLL_ID,
      p_user_id: USER_ID,
      p_token_hash: createHash('sha256').update(TOKEN).digest('hex'),
      p_question: 'which_one',
      p_option_count: 2,
      p_hours: 24,
    });
    for (const call of calls) expect(call.headers.get('authorization')).toBe('Bearer service-role-test');
  });

  test('never writes the token to a log line', async () => {
    await (await create().response).text();
    expect(info).toHaveBeenCalledWith(JSON.stringify({ outcome: 'created' }));
    expect(JSON.stringify(info.mock.calls)).not.toContain(TOKEN);
  });

  test('a day the app left out counts on the UTC day', async () => {
    const { calls, response } = create({ ...BODY, day: null });
    expect((await response).status).toBe(200);
    expect(JSON.parse(calls.find(({ route }) => route === 'quota')?.body ?? '')).toMatchObject({ p_day: null });
  });

  test('POST only, from a signed-in caller', async () => {
    const { fetch, calls } = world();
    expect((await handlePollCreate(post(BODY, AUTH, 'GET'), { env: ENV, fetch })).status).toBe(405);
    expect((await handlePollCreate(post(BODY, null), { env: ENV, fetch })).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  test.each([
    ['a body that is not JSON', '{'],
    ['an array', [BODY]],
    ['a poll id that is not a uuid', { ...BODY, pollId: '../x' }],
    ['a question outside the list', { ...BODY, question: 'Rate my face' }],
    ['one option', { ...BODY, options: 1 }],
    ['five options', { ...BODY, options: 5 }],
    ['a fractional option count', { ...BODY, options: 2.5 }],
    ['zero hours', { ...BODY, hours: 0 }],
    ['73 hours', { ...BODY, hours: 73 }],
    ['hours as text', { ...BODY, hours: '24' }],
    ['a day that is not a date', { ...BODY, day: 'tomorrow' }],
  ])('400 on %s, before any call', async (_label, body) => {
    const { calls, response } = create(body);
    const answer = await response;
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ error: 'invalid' });
    expect(calls).toHaveLength(0);
  });

  test('403 while the owner has the polls flag off, spending nothing', async () => {
    const { calls, response } = create(BODY, { config: () => json(200, { polls: false }) });
    const answer = await response;
    expect(answer.status).toBe(403);
    expect(await answer.json()).toEqual({ error: 'disabled' });
    expect(routes(calls)).toEqual(['config']);
  });

  test.each([
    ['one image short', ['1.webp']],
    ['one image too many', ['1.webp', '2.webp', '3.webp']],
    ['an image under another name', ['1.webp', '2.png']],
    ['no images', []],
  ])('409 images_missing with %s, before any quota is spent', async (_label, names) => {
    const { calls, response } = create(BODY, { list: () => listing(names) });
    const answer = await response;
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({ error: 'images_missing' });
    expect(routes(calls)).toEqual(['config', 'list']);
  });

  test("429 once today's five polls are spent, storing nothing", async () => {
    const { calls, response } = create(BODY, { quota: () => json(200, false) });
    const answer = await response;
    expect(answer.status).toBe(429);
    expect(await answer.json()).toEqual({ error: 'over_quota' });
    expect(routes(calls)).toEqual(['config', 'list', 'quota']);
  });

  test('409 conflict when the poll id was used before (a retry after a lost answer)', async () => {
    const { response } = create(BODY, { create: () => json(409, { code: '23505' }) });
    const answer = await response;
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({ error: 'conflict' });
  });

  test.each([
    ['the flag read', { config: () => json(500, {}) }],
    ['the listing', { list: () => json(500, {}) }],
    ['the quota', { quota: () => json(500, {}) }],
    ['the insert', { create: () => json(500, {}) }],
    ['an insert answer of another shape', { create: () => json(200, { id: POLL_ID }) }],
  ])('500 when %s fails', async (_label, overrides: Partial<World>) => {
    const answer = await create(BODY, overrides).response;
    expect(answer.status).toBe(500);
    expect(await answer.json()).toEqual({ error: 'internal' });
  });
});
