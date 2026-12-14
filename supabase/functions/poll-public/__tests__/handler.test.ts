/** @jest-environment node */
// supabase/functions/poll-public/__tests__/handler.test.ts
import { createHash, createHmac } from 'node:crypto';

import type { PollEnv, ServiceEnv } from '../../_shared/env.ts';
import { handlePollPublic } from '../handler.ts';

const { jest } = import.meta;

const OWNER = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const POLL_ID = '50000000-0000-4000-8000-000000000001';
const VOTER = '60000000-0000-4000-8000-000000000001';
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv';
const TOKEN_HASH = createHash('sha256').update(TOKEN).digest('hex');
const DAY_SALT = 'ab'.repeat(32);
const POLL_SALT = 'cd'.repeat(32);
const hmac = (salt: string, value: string): string => createHmac('sha256', Buffer.from(salt, 'hex')).update(value).digest('hex');
const PAGE = 'https://aabv21.github.io';
const LOCAL = 'http://127.0.0.1:54497';
const EXPIRES_AT = '2026-12-15T15:00:00+00:00';

const ENV: ServiceEnv & PollEnv = {
  supabaseUrl: 'http://supabase.test',
  serviceRoleKey: 'service-role-test',
  turnstileSecret: '',
  pollLocalOrigin: '',
};

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type Route = 'config' | 'view' | 'salts' | 'cast' | 'sign' | 'turnstile' | 'other';
type Call = { route: Route; url: URL; body: string };
type World = Record<Exclude<Route, 'other'>, (call: Call) => Response>;

function routeOf(url: URL): Route {
  if (url.origin === 'https://challenges.cloudflare.com') return 'turnstile';
  if (url.pathname === '/rest/v1/rpc/public_app_config') return 'config';
  if (url.pathname === '/rest/v1/rpc/poll_view') return 'view';
  if (url.pathname === '/rest/v1/rpc/poll_vote_salts') return 'salts';
  if (url.pathname === '/rest/v1/rpc/cast_poll_vote') return 'cast';
  if (url.pathname === '/storage/v1/object/sign/garments') return 'sign';
  return 'other';
}

const viewRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: POLL_ID,
  user_id: OWNER,
  question: 'which_one',
  option_count: 2,
  expires_at: EXPIRES_AT,
  closed_at: null,
  open: true,
  my_vote: null,
  counts: null,
  ...overrides,
});

const signed = (call: Call): Response => {
  const { paths } = JSON.parse(call.body) as { paths: string[] };
  return json(200, paths.map((path) => ({ path, signedURL: `/object/sign/garments/${path}?token=signed` })));
};

function world(overrides: Partial<World> = {}): { calls: Call[]; fetch: typeof fetch } {
  const answers: World = {
    config: () => json(200, { polls: true, captcha_site_key: null }),
    view: () => json(200, viewRow()),
    salts: () => json(200, { day_salt: DAY_SALT, poll_salt: POLL_SALT }),
    cast: () => json(200, 'voted'),
    sign: signed,
    turnstile: () => json(200, { success: true, action: 'poll_vote' }),
    ...overrides,
  };
  const calls: Call[] = [];
  const fakeFetch: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const route = routeOf(url);
    const call = { route, url, body: typeof init?.body === 'string' ? init.body : '' };
    calls.push(call);
    if (route === 'other') return Promise.reject(new Error(`unexpected ${url.href}`));
    return Promise.resolve(new Map(Object.entries(answers)).get(route)?.(call) ?? json(500, {}));
  };
  return { calls, fetch: fakeFetch };
}

type PostOptions = { origin?: string | null; method?: string; headers?: Record<string, string> };

/** As a browser's fetch sends it: a string body with its Content-Length. */
function request(body: unknown, { origin = PAGE, method = 'POST', headers = {} }: PostOptions = {}): Request {
  const text = method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;
  const length = text === null ? {} : { 'content-length': String(new TextEncoder().encode(text).length) };
  return new Request('http://functions.test/poll-public', {
    method,
    headers: { 'content-type': 'application/json', ...length, ...(origin === null ? {} : { origin }), ...headers },
    ...(text === null ? {} : { body: text }),
  });
}

const VIEW = { op: 'view', token: TOKEN, voterId: VOTER };
const VOTE = { op: 'vote', token: TOKEN, voterId: VOTER, option: 2 };
const CF = { 'cf-connecting-ip': '203.0.113.7' };

async function call(body: unknown, options: PostOptions = {}, overrides: Partial<World> = {}, env = ENV) {
  const { calls, fetch } = world(overrides);
  const response = await handlePollPublic(request(body, options), { env, fetch });
  const text = await response.text();
  return { calls, response, body: text === '' ? null : (JSON.parse(text) as unknown) };
}

const routes = (calls: readonly Call[]): Route[] => calls.map(({ route }) => route);
const imageUrl = (n: number): string => `http://supabase.test/storage/v1/object/sign/garments/${OWNER}/polls/${POLL_ID}/${String(n)}.webp?token=signed`;

let info: jest.SpiedFunction<typeof console.info>;
beforeEach(() => {
  info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  info.mockRestore();
});

describe('who may call', () => {
  test('a preflight from the page gets the CORS answer and touches nothing', async () => {
    const { calls, response } = await call(null, { method: 'OPTIONS' });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(PAGE);
    expect(response.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS');
    expect(response.headers.get('vary')).toBe('Origin');
    expect(calls).toHaveLength(0);
  });

  test.each([
    ['another site', 'https://evil.example'],
    ['a sandboxed or file page', 'null'],
    ['the page over http', 'http://aabv21.github.io'],
    ['a local page without local config', LOCAL],
  ])('403 for %s, with no CORS header, preflight or not', async (_label, origin) => {
    for (const method of ['OPTIONS', 'POST']) {
      const { calls, response } = await call(VIEW, { origin, method });
      expect(response.status).toBe(403);
      expect(response.headers.get('access-control-allow-origin')).toBeNull();
      expect(calls).toHaveLength(0);
    }
  });

  test('403 for a call with no Origin at all (no browser leaves it out of a cross-site POST)', async () => {
    const { calls, response } = await call(VIEW, { origin: null });
    expect(response.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  test('a local page is allowed only when local config names its loopback origin', async () => {
    const { response } = await call(VIEW, { origin: LOCAL }, {}, { ...ENV, pollLocalOrigin: LOCAL });
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(LOCAL);
  });

  test('405 for any other method, still answered with CORS', async () => {
    const { response } = await call(null, { method: 'GET' });
    expect(response.status).toBe(405);
    expect(response.headers.get('access-control-allow-origin')).toBe(PAGE);
  });
});

describe('what it accepts', () => {
  test.each([
    ['a body that is not JSON', '{'],
    ['an unknown op', { ...VIEW, op: 'list' }],
    ['a short token', { ...VIEW, token: 'abc' }],
    ['a token in another alphabet', { ...VIEW, token: 'AbCdEfGhIjKlMnOpQrSt+=' }],
    ['a voter id that is not a uuid', { ...VIEW, voterId: 'me' }],
    ['option 0', { ...VOTE, option: 0 }],
    ['option 5', { ...VOTE, option: 5 }],
    ['a fractional option', { ...VOTE, option: 1.5 }],
    ['an option as text', { ...VOTE, option: '1' }],
    ['a captcha token that is not text', { ...VOTE, captchaToken: 42 }],
  ])('400 on %s, before any call', async (_label, body) => {
    const { calls, response, body: answer } = await call(body);
    expect(response.status).toBe(400);
    expect(answer).toEqual({ error: 'invalid' });
    expect(calls).toHaveLength(0);
  });

  test('413 for a body over 2 KB, before any call', async () => {
    const { calls, response, body } = await call({ ...VIEW, padding: 'x'.repeat(2100) });
    expect(response.status).toBe(413);
    expect(body).toEqual({ error: 'too_large' });
    expect(calls).toHaveLength(0);
  });

  test('a streamed body is cut off past 2 KB whatever its Content-Length said, and one without a length meets the same cap', async () => {
    const { calls, fetch } = world();
    const encoder = new TextEncoder();
    const pulls = { count: 0 };
    const endless = (): ReadableStream<Uint8Array> =>
      new ReadableStream(
        {
          pull(controller) {
            pulls.count += 1;
            controller.enqueue(encoder.encode('x'.repeat(1024)));
          },
        },
        { highWaterMark: 0 },
      );
    const send = (headers: Record<string, string>) =>
      handlePollPublic(
        new Request('http://functions.test/poll-public', { method: 'POST', body: endless(), duplex: 'half', headers: { origin: PAGE, ...headers } } as RequestInit),
        { env: ENV, fetch },
      );
    const lying = await send({ 'content-length': '100' });
    expect(lying.status).toBe(413);
    expect(pulls.count).toBeLessThanOrEqual(3);
    // Without a Content-Length (a chunked body) the same streamed cap applies: nothing is refused just for the header.
    const chunked = await send({ 'transfer-encoding': 'chunked' });
    expect(chunked.status).toBe(413);
    expect(await chunked.json()).toEqual({ error: 'too_large' });
    expect(calls).toHaveLength(0);
  });

  test('404 while the owner has polls off, whatever the token', async () => {
    const { calls, response, body } = await call(VIEW, {}, { config: () => json(200, { polls: false }) });
    expect(response.status).toBe(404);
    expect(body).toEqual({ error: 'not_found' });
    expect(routes(calls)).toEqual(['config']);
  });
});

describe('viewing', () => {
  test('an open poll before voting: the images for 15 minutes, no counts, and the token only as its hash', async () => {
    const { calls, response, body } = await call(VIEW);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('access-control-allow-origin')).toBe(PAGE);
    expect(body).toEqual({
      question: 'which_one',
      optionCount: 2,
      expiresAt: EXPIRES_AT,
      open: true,
      closed: false,
      myVote: null,
      counts: null,
      options: [
        { position: 1, imageUrl: imageUrl(1) },
        { position: 2, imageUrl: imageUrl(2) },
      ],
      captchaSiteKey: null,
    });
    expect(routes(calls)).toEqual(['config', 'view', 'sign']);
    expect(JSON.parse(calls[1]?.body ?? '')).toEqual({ p_token_hash: TOKEN_HASH, p_voter_id: VOTER });
    expect(JSON.parse(calls[2]?.body ?? '')).toEqual({
      expiresIn: 900,
      paths: [`${OWNER}/polls/${POLL_ID}/1.webp`, `${OWNER}/polls/${POLL_ID}/2.webp`],
    });
    for (const sent of calls) expect(sent.body).not.toContain(TOKEN);
  });

  test("the site key the owner set, so the page can show the check; a malformed one isn't passed on", async () => {
    const key = '1x00000000000000000000AA';
    expect((await call(VIEW, {}, { config: () => json(200, { polls: true, captcha_site_key: key }) })).body).toMatchObject({ captchaSiteKey: key });
    expect((await call(VIEW, {}, { config: () => json(200, { polls: true, captcha_site_key: '"><b>' }) })).body).toMatchObject({
      captchaSiteKey: null,
    });
  });

  test('after voting: the counts and the voter’s own pick', async () => {
    const { body } = await call(VIEW, {}, { view: () => json(200, viewRow({ my_vote: 2, counts: [3, 5] })) });
    expect(body).toMatchObject({ myVote: 2, counts: [3, 5], options: [{ position: 1 }, { position: 2 }] });
  });

  test('an ended poll shows a voter the result, and someone who never voted nothing at all', async () => {
    const ended = { open: false, expires_at: '2026-12-01T00:00:00+00:00' };
    const voter = await call(VIEW, {}, { view: () => json(200, viewRow({ ...ended, my_vote: 1, counts: [4, 1] })) });
    expect(voter.body).toMatchObject({ open: false, myVote: 1, counts: [4, 1], options: [{ imageUrl: imageUrl(1) }, { imageUrl: imageUrl(2) }] });
    const stranger = await call(VIEW, {}, { view: () => json(200, viewRow(ended)) });
    expect(stranger.body).toMatchObject({ open: false, myVote: null, counts: null, options: [] });
    expect(routes(stranger.calls)).toEqual(['config', 'view']);
  });

  test('a poll its owner closed early reads as closed', async () => {
    const { body } = await call(VIEW, {}, { view: () => json(200, viewRow({ open: false, closed_at: '2026-12-14T10:00:00+00:00' })) });
    expect(body).toMatchObject({ open: false, closed: true });
  });

  test('an image Storage no longer has comes back without a URL', async () => {
    const { body } = await call(VIEW, {}, { sign: () => json(200, [{ path: `${OWNER}/polls/${POLL_ID}/1.webp`, signedURL: '/object/sign/x?token=t' }]) });
    expect(body).toMatchObject({ options: [{ position: 1 }, { position: 2, imageUrl: null }] });
  });

  test('404 for a token no poll has', async () => {
    const { response, body } = await call(VIEW, {}, { view: () => json(200, null) });
    expect(response.status).toBe(404);
    expect(body).toEqual({ error: 'not_found' });
  });

  test.each([
    ['an owner that is not a uuid', viewRow({ user_id: '../x' })],
    ['an unknown question', viewRow({ question: 'free text' })],
    ['counts of the wrong length', viewRow({ my_vote: 1, counts: [1] })],
  ])('500 on a view row with %s', async (_label, row) => {
    const { response } = await call(VIEW, {}, { view: () => json(200, row) });
    expect(response.status).toBe(500);
  });
});

describe('voting', () => {
  test("hashes the voter's network with the day's salt for the hour and the poll's salt for the poll, votes, then answers the counts", async () => {
    const { calls, response, body } = await call(VOTE, { headers: CF }, { view: () => json(200, viewRow({ my_vote: 2, counts: [0, 1] })) });
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ myVote: 2, counts: [0, 1] });
    expect(routes(calls)).toEqual(['config', 'salts', 'cast', 'view', 'sign']);
    expect(JSON.parse(calls[1]?.body ?? '')).toEqual({ p_token_hash: TOKEN_HASH });
    expect(JSON.parse(calls[2]?.body ?? '')).toEqual({
      p_token_hash: TOKEN_HASH,
      p_voter_id: VOTER,
      p_ip_hash: hmac(DAY_SALT, '203.0.113.7'),
      p_net_hash: hmac(POLL_SALT, '203.0.113.7'),
      p_position: 2,
    });
    for (const sent of calls) expect(sent.body).not.toContain('203.0.113.7');
    expect(info).toHaveBeenCalledWith(JSON.stringify({ outcome: 'voted', ip: 'cf', captcha: 'off' }));
    expect(JSON.stringify(info.mock.calls)).not.toContain('203.0.113.7');
  });

  test("x-forwarded-for, forged or not, is never a network: without Cloudflare's header the vote counts in the shared unknown bucket", async () => {
    const sent = (calls: readonly Call[]) => JSON.parse(calls[2]?.body ?? '') as { p_ip_hash: string; p_net_hash: string };
    const forged = await call(VOTE, { headers: { 'x-forwarded-for': '6.6.6.6, 198.51.100.1' } });
    expect(sent(forged.calls)).toMatchObject({ p_ip_hash: hmac(DAY_SALT, 'unknown'), p_net_hash: hmac(POLL_SALT, 'unknown') });
    expect(info).toHaveBeenCalledWith(JSON.stringify({ outcome: 'voted', ip: 'none', captcha: 'off' }));
    const both = await call(VOTE, { headers: { ...CF, 'x-forwarded-for': '6.6.6.6' } });
    expect(sent(both.calls).p_ip_hash).toBe(hmac(DAY_SALT, '203.0.113.7'));
  });

  test('an IPv6 voter counts as its /64 for the hour and its /56 in the poll', async () => {
    const { calls } = await call(VOTE, { headers: { 'cf-connecting-ip': '2001:db8:85a3:8d3:1319:8a2e:370:7348' } });
    expect(JSON.parse(calls[2]?.body ?? '')).toMatchObject({
      p_ip_hash: hmac(DAY_SALT, '2001:db8:85a3:8d3::/64'),
      p_net_hash: hmac(POLL_SALT, '2001:db8:85a3:800::/56'),
    });
  });

  test("a poll whose own salt is gone (ended and cleaned up) still gets an answer: its vote hashes under the day's salt", async () => {
    const { calls } = await call(VOTE, { headers: CF }, { salts: () => json(200, { day_salt: DAY_SALT, poll_salt: null }), cast: () => json(200, 'closed') });
    expect(JSON.parse(calls[2]?.body ?? '')).toMatchObject({ p_net_hash: hmac(DAY_SALT, '203.0.113.7') });
  });

  test('a second vote by the same voter answers the result they already gave', async () => {
    const { response, body } = await call(VOTE, { headers: CF }, { cast: () => json(200, 'already_voted'), view: () => json(200, viewRow({ my_vote: 1, counts: [1, 0] })) });
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ myVote: 1 });
  });

  test.each([
    ['not_found', 404, 'not_found'],
    ['closed', 410, 'closed'],
    ['full', 409, 'full'],
    ['network_limit', 409, 'network_limit'],
    ['rate_limited', 429, 'rate_limited'],
    ['invalid', 400, 'invalid'],
  ])('%s answers %i', async (outcome, status, error) => {
    const { response, body, calls } = await call(VOTE, { headers: CF }, { cast: () => json(200, outcome) });
    expect(response.status).toBe(status);
    expect(body).toEqual({ error });
    expect(routes(calls)).toEqual(['config', 'salts', 'cast']);
  });

  test('500 on an outcome this version does not know, or a failed call', async () => {
    expect((await call(VOTE, { headers: CF }, { cast: () => json(200, 'maybe') })).response.status).toBe(500);
    expect((await call(VOTE, { headers: CF }, { salts: () => json(500, {}) })).response.status).toBe(500);
    expect((await call(VOTE, { headers: CF }, { salts: () => json(200, { day_salt: 'zz', poll_salt: null }) })).response.status).toBe(500);
    expect((await call(VOTE, { headers: CF }, { cast: () => json(500, {}) })).response.status).toBe(500);
  });
});

describe('the Turnstile check on a vote', () => {
  const KEY = '1x00000000000000000000AA';
  const withKey = { config: () => json(200, { polls: true, captcha_site_key: KEY }) };
  const SECRET = { ...ENV, turnstileSecret: 'turnstile-secret' };

  test('with a secret and a site key, a vote needs a token Cloudflare accepts for poll_vote', async () => {
    const passed = await call({ ...VOTE, captchaToken: 'solved' }, { headers: CF }, withKey, SECRET);
    expect(passed.response.status).toBe(200);
    expect(routes(passed.calls).slice(0, 3)).toEqual(['config', 'turnstile', 'salts']);
    expect(Object.fromEntries(new URLSearchParams(passed.calls[1]?.body ?? ''))).toEqual({ secret: 'turnstile-secret', response: 'solved' });
    expect(info).toHaveBeenCalledWith(JSON.stringify({ outcome: 'voted', ip: 'cf', captcha: 'checked' }));

    const refused = await call({ ...VOTE, captchaToken: 'solved' }, { headers: CF }, { ...withKey, turnstile: () => json(200, { success: false }) }, SECRET);
    expect(refused.response.status).toBe(403);
    expect(refused.body).toEqual({ error: 'captcha' });
    expect(routes(refused.calls)).toEqual(['config', 'turnstile']);
    expect(info).toHaveBeenCalledWith(JSON.stringify({ outcome: 'captcha', ip: 'cf', captcha: 'checked' }));

    const missing = await call(VOTE, { headers: CF }, withKey, SECRET);
    expect(missing.response.status).toBe(403);
    expect(routes(missing.calls)).toEqual(['config']);
  });

  test('no check without the secret, or while the site key is off (the page shows no widget then), and the log says so', async () => {
    expect(routes((await call(VOTE, { headers: CF }, withKey, ENV)).calls)).not.toContain('turnstile');
    // A site key with no secret: the page shows the widget but nothing checks it, which the owner sees in the log.
    expect(info).toHaveBeenLastCalledWith(JSON.stringify({ outcome: 'voted', ip: 'cf', captcha: 'off' }));
    expect(routes((await call(VOTE, { headers: CF }, {}, SECRET)).calls)).not.toContain('turnstile');
  });

  test('a view never asks Cloudflare', async () => {
    expect(routes((await call(VIEW, {}, withKey, SECRET)).calls)).not.toContain('turnstile');
  });
});
