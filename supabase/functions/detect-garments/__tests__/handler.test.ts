/** @jest-environment node */
// supabase/functions/detect-garments/__tests__/handler.test.ts
import { readFileSync } from 'node:fs';

import { buildDetectionRequest } from '../../_shared/detection.ts';
import type { ClaudeEnv, ServiceEnv } from '../../_shared/env.ts';
import { EXTRACTION_CLAUDE_TIMEOUT_MS } from '../../_shared/extraction.ts';
import { MAX_BODY_BYTES, MAX_IMAGE_BYTES } from '../../_shared/imageInput.ts';
import { type DetectGarmentsResponse, handleDetectGarments } from '../handler.ts';

const { jest } = import.meta;

const USER_ID = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const TODAY = '2026-12-12';

const ENV: ServiceEnv & ClaudeEnv = {
  supabaseUrl: 'http://supabase.test',
  serviceRoleKey: 'service-role-test',
  anthropicApiKey: 'anthropic-key-test',
  anthropicBaseUrl: 'http://anthropic.test',
};

const base64url = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
const token = (claims: unknown): string =>
  `${base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${base64url(JSON.stringify(claims))}.signature`;
const AUTH = `Bearer ${token({ sub: USER_ID, role: 'authenticated' })}`;
const ANON = `Bearer ${token({ role: 'anon' })}`;

/** A WebP's RIFF header followed by `size` bytes in all. */
function webp(size = 64): string {
  const bytes = Buffer.alloc(size, 7);
  bytes.write('RIFF', 0, 'latin1');
  bytes.writeUInt32LE(size - 8, 4);
  bytes.write('WEBPVP8 ', 8, 'latin1');
  return bytes.toString('base64');
}

function jpeg(size = 64): string {
  const bytes = Buffer.alloc(size, 7);
  bytes.set([0xff, 0xd8, 0xff, 0xe0], 0);
  return bytes.toString('base64');
}

const IMAGE = webp();

function fixture(name: string): unknown {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed fixture directory in the repo, not user input.
  return JSON.parse(readFileSync(new URL(`../../_shared/__tests__/fixtures/${name}.json`, import.meta.url), 'utf8')) as unknown;
}

type RouteName = 'quota' | 'claude' | 'other';
type Call = { route: RouteName; method: string; url: URL; body: string | undefined; headers: Headers };

function routeOf(method: string, url: URL): RouteName {
  if (url.origin === ENV.anthropicBaseUrl && url.pathname === '/v1/messages' && method === 'POST') return 'claude';
  if (url.pathname === '/rest/v1/rpc/consume_quota' && method === 'POST') return 'quota';
  return 'other';
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type World = { quota: () => Response; claude: (signal: AbortSignal | undefined) => Promise<Response> };

function world(overrides: Partial<World> = {}): World {
  return { quota: () => json(200, true), claude: () => Promise.resolve(json(200, fixture('claude-detection'))), ...overrides };
}

function fakeFetch(w: World) {
  const calls: Call[] = [];
  const fetch: typeof globalThis.fetch = (input, init = {}) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init.method ?? 'GET';
    const url = new URL(href);
    const route = routeOf(method, url);
    calls.push({ route, method, url, body: typeof init.body === 'string' ? init.body : undefined, headers: new Headers(init.headers) });
    switch (route) {
      case 'quota':
        return Promise.resolve(w.quota());
      case 'claude':
        return w.claude(init.signal ?? undefined);
      case 'other':
        return Promise.reject(new Error(`unexpected request ${method} ${url.href}`));
    }
  };
  return { fetch, calls };
}

const INPUT = { image: IMAGE, mediaType: 'image/webp', date: TODAY };

function detectRequest(body: unknown = INPUT, { auth = AUTH, method = 'POST' }: { auth?: string | null; method?: string } = {}): Request {
  const headers = { 'content-type': 'application/json', ...(auth === null ? {} : { authorization: auth }) };
  return new Request('http://functions.test/detect-garments', {
    method,
    headers,
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
}

async function detect(w: World = world(), request: Request = detectRequest()) {
  const fake = fakeFetch(w);
  const response = await handleDetectGarments(request, { env: ENV, fetch: fake.fetch });
  return { response, body: (await response.json()) as unknown, ...fake };
}

const routes = (calls: Call[]): RouteName[] => calls.map((call) => call.route);

let infoSpy: jest.SpyInstance<void, Parameters<typeof console.info>>;

beforeEach(() => {
  infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const logged = (): unknown[] => infoSpy.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown);

describe('request checks', () => {
  test('a method other than POST → 405', async () => {
    const { response, calls } = await detect(world(), detectRequest(undefined, { method: 'GET' }));
    expect(response.status).toBe(405);
    expect(calls).toEqual([]);
  });

  test.each([
    ['no token', null],
    ['the anon key', ANON],
  ])('%s → 401 before any fetch', async (_name, auth) => {
    const { response, body, calls } = await detect(world(), detectRequest(INPUT, { auth }));
    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'unauthorized' });
    expect(calls).toEqual([]);
  });

  test.each([
    ['not JSON', '{nope'],
    ['an array', '[]'],
    ['no image', { mediaType: 'image/webp', date: TODAY }],
    ['no local day', { image: IMAGE, mediaType: 'image/webp' }],
    ['a day that isn’t a date', { ...INPUT, date: '2026-02-30' }],
    ['another media type', { ...INPUT, mediaType: 'image/png' }],
    ['base64 that isn’t base64', { ...INPUT, image: 'not base64!' }],
    ['a JPEG declared as a WebP', { ...INPUT, image: jpeg() }],
    ['a WebP declared as a JPEG', { ...INPUT, mediaType: 'image/jpeg' }],
  ])('%s → 400 invalid_input before any fetch', async (_name, body) => {
    const { response, body: answer, calls } = await detect(world(), detectRequest(body));
    expect(response.status).toBe(400);
    expect(answer).toEqual({ error: 'invalid_input' });
    expect(calls).toEqual([]);
  });

  test('a JPEG is accepted', async () => {
    const { response, calls } = await detect(world(), detectRequest({ ...INPUT, image: jpeg(), mediaType: 'image/jpeg' }));
    expect(response.status).toBe(200);
    expect(JSON.parse(calls[1]?.body ?? '{}')).toEqual(buildDetectionRequest(jpeg(), 'image/jpeg'));
  });

  test('an image over 1.5 MB → 413 image_too_large before the quota', async () => {
    const { response, body, calls } = await detect(world(), detectRequest({ ...INPUT, image: webp(MAX_IMAGE_BYTES + 3) }));
    expect(response.status).toBe(413);
    expect(body).toEqual({ error: 'image_too_large' });
    expect(calls).toEqual([]);
  });

  test('a body over the cap → 413 before it is parsed', async () => {
    const { response, calls } = await detect(world(), detectRequest('x'.repeat(MAX_BODY_BYTES + 1)));
    expect(response.status).toBe(413);
    expect(calls).toEqual([]);
  });
});

describe('detecting', () => {
  test('spends one detection use on the local day, then calls Claude with the detection request', async () => {
    const { calls } = await detect();
    expect(routes(calls)).toEqual(['quota', 'claude']);
    const [quota, claude] = calls;
    expect(JSON.parse(quota?.body ?? '{}')).toEqual({ p_user_id: USER_ID, p_kind: 'detection', p_day: TODAY });
    expect(quota?.headers.get('authorization')).toBe(`Bearer ${ENV.serviceRoleKey}`);
    expect(JSON.parse(claude?.body ?? '{}')).toEqual(buildDetectionRequest(IMAGE, 'image/webp'));
    expect(claude?.headers.get('x-api-key')).toBe(ENV.anthropicApiKey);
  });

  test('answers the sanitized garments, logged with their count', async () => {
    const { response, body } = await detect();
    expect(response.status).toBe(200);
    expect(body).toEqual({
      garments: [
        { category: 'shirt', box: [262, 168, 708, 498], confidence: 'high' },
        { category: 'jeans', box: [318, 452, 652, 905], confidence: 'high' },
        { category: 'sneakers', box: [300, 880, 690, 990], confidence: 'medium' },
      ],
    } satisfies DetectGarmentsResponse);
    expect(logged()).toEqual([{ outcome: 'detected', count: '3' }]);
  });

  test('an answer with no pieces → 200 with an empty list', async () => {
    const empty = { type: 'message', content: [{ type: 'text', text: '{"garments":[]}' }], stop_reason: 'end_turn' };
    const { response, body } = await detect(world({ claude: () => Promise.resolve(json(200, empty)) }));
    expect(response.status).toBe(200);
    expect(body).toEqual({ garments: [] });
    expect(logged()).toEqual([{ outcome: 'detected', count: '0' }]);
  });

  test('an answer cut at max_tokens answers the pieces it finished, logged as truncated', async () => {
    const text = '{"garments":[{"category":"shirt","box":[262,168,708,498],"confidence":"high"},{"category":"jea';
    const cut = { type: 'message', content: [{ type: 'text', text }], stop_reason: 'max_tokens' };
    const { response, body } = await detect(world({ claude: () => Promise.resolve(json(200, cut)) }));
    expect(response.status).toBe(200);
    expect(body).toEqual({ garments: [{ category: 'shirt', box: [262, 168, 708, 498], confidence: 'high' }] });
    expect(logged()).toEqual([{ outcome: 'detected', count: '1', truncated: 'true' }]);
  });

  test('over the quota → 429 over_quota and Claude is never called', async () => {
    const { response, body, calls } = await detect(world({ quota: () => json(200, false) }));
    expect(response.status).toBe(429);
    expect(body).toEqual({ error: 'over_quota' });
    expect(routes(calls)).toEqual(['quota']);
  });

  test('the quota rpc failing → 500 internal with no Claude call (fails closed)', async () => {
    const { response, body, calls } = await detect(world({ quota: () => json(500, { message: 'down' }) }));
    expect(response.status).toBe(500);
    expect(body).toEqual({ error: 'internal' });
    expect(routes(calls)).toEqual(['quota']);
  });

  test.each([
    ['Claude answering 500', () => Promise.resolve(json(500, { type: 'error' })), 'unavailable'],
    ['a network error', () => Promise.reject(new TypeError('fetch failed')), 'unavailable'],
    ['a refusal', () => Promise.resolve(json(200, { type: 'message', content: [], stop_reason: 'refusal' })), 'unreadable'],
    ['prose instead of JSON', () => Promise.resolve(json(200, { type: 'message', content: [{ type: 'text', text: 'A shirt.' }] })), 'unreadable'],
  ])('%s → 503 analysis_unavailable, the quota spent', async (_name, claude, outcome) => {
    const { response, body, calls } = await detect(world({ claude }));
    expect(response.status).toBe(503);
    expect(body).toEqual({ error: 'analysis_unavailable' });
    expect(routes(calls)).toEqual(['quota', 'claude']);
    expect(logged()).toEqual([{ outcome }]);
  });

  test('Claude is given up on after the extraction timeout', async () => {
    jest.useFakeTimers();
    const hung = (signal: AbortSignal | undefined): Promise<Response> =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    const pending = detect(world({ claude: hung }));
    await jest.advanceTimersByTimeAsync(EXTRACTION_CLAUDE_TIMEOUT_MS - 1);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    const { response } = await pending;
    expect(response.status).toBe(503);
  });
});

describe('the photo is never kept', () => {
  test('no Storage, table or cache call: only the quota and Claude', async () => {
    const { calls } = await detect();
    expect(calls.map((call) => `${call.method} ${call.url.pathname}`)).toEqual(['POST /rest/v1/rpc/consume_quota', 'POST /v1/messages']);
  });

  test('the logs carry outcome words only: never the photo or the model’s answer', async () => {
    await detect(world({ claude: () => Promise.resolve(json(200, fixture('claude-adversarial-detection'))) }));
    const lines = infoSpy.mock.calls.map(([line]) => String(line)).join('\n');
    expect(lines).not.toContain(IMAGE);
    expect(lines).not.toContain('coat');
    expect(lines).not.toContain('SYSTEM');
  });
});

describe('prompt injection through the photo', () => {
  test('an instruction as a category, extra fields and out-of-range boxes reach the app only as catalog values and 0–1000 boxes', async () => {
    const { body } = await detect(world({ claude: () => Promise.resolve(json(200, fixture('claude-adversarial-detection'))) }));
    expect(body).toEqual({
      garments: [
        { category: 'coat', box: [0, 300, 901, 1000], confidence: 'low' },
        { category: 'bag', box: [600, 500, 800, 700], confidence: 'medium' },
        { category: 'watch', box: [50, 600, 120, 680], confidence: 'low' },
      ],
    });
  });
});
