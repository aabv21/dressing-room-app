/** @jest-environment node */
// supabase/functions/import-link/__tests__/handler.test.ts
import type { ServiceEnv } from '../../_shared/env.ts';
import type { ResolveDns } from '../../_shared/linkGuard.ts';
import { handleImportLink, type ImportLinkResponse } from '../handler.ts';

const { jest } = import.meta;

const USER_ID = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const TODAY = '2026-12-12';
const ENV: ServiceEnv = { supabaseUrl: 'http://supabase.test', serviceRoleKey: 'service-role-test' };

const base64url = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
const AUTH = `Bearer ${base64url('{"alg":"HS256"}')}.${base64url(JSON.stringify({ sub: USER_ID, role: 'authenticated' }))}.sig`;

const PAGE_URL = 'https://shop.example/p/brisa';
const IMAGE_URL = 'https://cdn.shop.example/brisa.webp';

const PRODUCT_PAGE = `<!doctype html><html><head><title>Brisa | Acme</title>
<script type="application/ld+json">${JSON.stringify({
  '@type': 'Product',
  name: 'Camisa Brisa',
  image: IMAGE_URL,
  brand: { name: 'Acme' },
  color: 'Navy',
  offers: { price: '129900', priceCurrency: 'COP' },
})}</script></head></html>`;

/** A WebP's RIFF header followed by `size` bytes in all. */
function webp(size = 64): Uint8Array<ArrayBuffer> {
  const bytes = Buffer.alloc(size, 7);
  bytes.write('RIFF', 0, 'latin1');
  bytes.writeUInt32LE(size - 8, 4);
  bytes.write('WEBPVP8 ', 8, 'latin1');
  return new Uint8Array(bytes);
}

const page = (body: string, headers: Record<string, string> = {}) => (): Response =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
const image = (bytes: Uint8Array<ArrayBuffer>, type = 'image/webp') => (): Response =>
  new Response(bytes, { status: 200, headers: { 'content-type': type } });

type World = { quota: boolean | Response; pages: Record<string, () => Response> };

function fakeFetch(w: World): { fetch: typeof fetch; calls: { url: string; body: string | undefined }[] } {
  const calls: { url: string; body: string | undefined }[] = [];
  const fetchFn: typeof fetch = (input, init = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, body: typeof init.body === 'string' ? init.body : undefined });
    if (url === `${ENV.supabaseUrl}/rest/v1/rpc/consume_quota`) {
      return Promise.resolve(
        w.quota instanceof Response ? w.quota : new Response(JSON.stringify(w.quota), { status: 200, headers: { 'content-type': 'application/json' } }),
      );
    }
    const respond = new Map(Object.entries(w.pages)).get(url);
    return respond === undefined ? Promise.reject(new TypeError('connection refused')) : Promise.resolve(respond());
  };
  return { fetch: fetchFn, calls };
}

const PUBLIC_DNS: ResolveDns = (_host, type) => Promise.resolve(type === 'A' ? ['93.184.215.14'] : []);

function request(body: unknown, init: { method?: string; auth?: string | null } = {}): Request {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (init.auth !== null) headers.set('authorization', init.auth ?? AUTH);
  return new Request('http://localhost/functions/v1/import-link', {
    method: init.method ?? 'POST',
    headers,
    ...(init.method === 'GET' ? {} : { body: JSON.stringify(body) }),
  });
}

async function run(body: unknown, w: World, init: { method?: string; auth?: string | null } = {}, resolveDns = PUBLIC_DNS) {
  const { fetch, calls } = fakeFetch(w);
  const response = await handleImportLink(request(body, init), { env: ENV, fetch, resolveDns });
  return { status: response.status, body: (await response.json()) as unknown, calls };
}

type Call = { url: string; body: string | undefined };
const quotaCalls = (calls: Call[]): Call[] => calls.filter((call) => call.url.endsWith('/rpc/consume_quota'));

let logs: string[];

beforeEach(() => {
  logs = [];
  jest.spyOn(console, 'info').mockImplementation((line: unknown) => {
    logs.push(String(line));
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('import-link: the request', () => {
  test('anything but POST is 405', async () => {
    expect((await run(null, { quota: true, pages: {} }, { method: 'GET' })).status).toBe(405);
  });

  test('no signed-in caller is 401', async () => {
    expect((await run({ url: PAGE_URL, date: TODAY }, { quota: true, pages: {} }, { auth: null })).status).toBe(401);
  });

  test.each([
    ['no url', { date: TODAY }],
    ['a url that is not text', { url: 42, date: TODAY }],
    ['a url over 2,048 characters', { url: `https://shop.example/${'a'.repeat(2048)}`, date: TODAY }],
    ['text that is not a link', { url: 'camisa azul', date: TODAY }],
    ['no date', { url: PAGE_URL }],
    ['a bad date', { url: PAGE_URL, date: '2026-13-40' }],
  ])('%s is 400', async (_label, body) => {
    const result = await run(body, { quota: true, pages: {} });
    expect(result).toMatchObject({ status: 400, body: { error: 'invalid_input' } });
    expect(quotaCalls(result.calls)).toHaveLength(0);
  });
});

describe('import-link: the quota', () => {
  test.each(['http://shop.example/p', 'https://127.0.0.1/', 'https://localhost/', 'https://shop.example:8443/', 'https://a:b@shop.example/'])(
    '%s is blocked before any network use, without spending a use',
    async (url) => {
      const result = await run({ url, date: TODAY }, { quota: true, pages: {} });
      expect(result).toMatchObject({ status: 200, body: { kind: 'failed', reason: 'blocked', product: null } });
      expect(result.calls).toHaveLength(0);
    },
  );

  test('spends one link_import use on the caller\'s local day before fetching', async () => {
    const result = await run({ url: PAGE_URL, date: TODAY }, { quota: true, pages: { [PAGE_URL]: page(PRODUCT_PAGE), [IMAGE_URL]: image(webp()) } });
    const [quota] = quotaCalls(result.calls);
    expect(JSON.parse(quota?.body ?? 'null') as unknown).toEqual({ p_user_id: USER_ID, p_kind: 'link_import', p_day: TODAY });
    expect(result.calls[0]?.url).toBe(`${ENV.supabaseUrl}/rest/v1/rpc/consume_quota`);
  });

  test('over the quota: 429 and the page is never fetched', async () => {
    const result = await run({ url: PAGE_URL, date: TODAY }, { quota: false, pages: { [PAGE_URL]: page(PRODUCT_PAGE) } });
    expect(result).toMatchObject({ status: 429, body: { error: 'over_quota' } });
    expect(result.calls.map((call) => call.url)).toEqual([`${ENV.supabaseUrl}/rest/v1/rpc/consume_quota`]);
  });

  test('a failed quota call is 500 and nothing is fetched', async () => {
    const result = await run({ url: PAGE_URL, date: TODAY }, { quota: new Response('boom', { status: 500 }), pages: { [PAGE_URL]: page(PRODUCT_PAGE) } });
    expect(result).toMatchObject({ status: 500, body: { error: 'internal' } });
    expect(result.calls).toHaveLength(1);
  });
});

describe('import-link: the answer', () => {
  test('a product page and its WebP: the product, the final URL and the image', async () => {
    const pages = {
      'https://shop.example/brisa': () => new Response(null, { status: 301, headers: { location: PAGE_URL } }),
      [PAGE_URL]: page(PRODUCT_PAGE),
      [IMAGE_URL]: image(webp(80)),
    };
    const result = await run({ url: 'https://shop.example/brisa', date: TODAY }, { quota: true, pages });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      kind: 'ok',
      product: { sourceUrl: PAGE_URL, name: 'Camisa Brisa', imageUrl: IMAGE_URL, price: 129900, currency: 'COP', brand: 'Acme', color: 'Navy' },
      image: { mediaType: 'image/webp', data: Buffer.from(webp(80)).toString('base64') },
    } satisfies ImportLinkResponse);
  });

  test.each([
    ['image/jpeg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8])],
    ['image/png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])],
  ])('a %s image is answered as such', async (type, bytes) => {
    const result = await run({ url: PAGE_URL, date: TODAY }, { quota: true, pages: { [PAGE_URL]: page(PRODUCT_PAGE), [IMAGE_URL]: image(bytes, type) } });
    expect(result.body).toMatchObject({ kind: 'ok', image: { mediaType: type, data: Buffer.from(bytes).toString('base64') } });
  });

  test('a windows-1252 page reads its accents right', async () => {
    const body = Uint8Array.from([...Buffer.from('<title>Camisa de lino ', 'latin1'), 0xf1, ...Buffer.from('a</title>', 'latin1')]);
    const pages = { [PAGE_URL]: () => new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=windows-1252' } }) };
    const result = await run({ url: PAGE_URL, date: TODAY }, { quota: true, pages });
    expect(result.body).toMatchObject({ kind: 'failed', reason: 'no_image', product: { name: 'Camisa de lino ña' } });
  });

  test('a page with a product but no image: no_image, keeping the product for a screenshot', async () => {
    const result = await run(
      { url: PAGE_URL, date: TODAY },
      { quota: true, pages: { [PAGE_URL]: page('<title>Gorra</title><meta property="product:price:amount" content="20"><meta property="product:price:currency" content="USD">') } },
    );
    expect(result.body).toEqual({ kind: 'failed', reason: 'no_image', product: { sourceUrl: PAGE_URL, name: 'Gorra', price: 20, currency: 'USD' } });
  });

  test.each([
    ['is HTML', () => page('<html></html>')()],
    ['says WebP but holds a JPEG', image(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]), 'image/webp')],
    ['is a GIF', image(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]), 'image/gif')],
    ['is empty', image(new Uint8Array(0))],
    ['fails', () => new Response('gone', { status: 404 })],
  ])('an image that %s: no_image', async (_label, respond) => {
    const result = await run({ url: PAGE_URL, date: TODAY }, { quota: true, pages: { [PAGE_URL]: page(PRODUCT_PAGE), [IMAGE_URL]: respond } });
    expect(result.body).toMatchObject({ kind: 'failed', reason: 'no_image', product: { name: 'Camisa Brisa' } });
  });

  test('an image on a host that resolves privately is never fetched: no_image', async () => {
    const dns: ResolveDns = (host, type) => Promise.resolve(type === 'AAAA' ? [] : host === 'cdn.shop.example' ? ['10.0.0.8'] : ['93.184.215.14']);
    const result = await run({ url: PAGE_URL, date: TODAY }, { quota: true, pages: { [PAGE_URL]: page(PRODUCT_PAGE), [IMAGE_URL]: image(webp()) } }, {}, dns);
    expect(result.body).toMatchObject({ kind: 'failed', reason: 'no_image' });
    expect(result.calls.map((call) => call.url)).not.toContain(IMAGE_URL);
  });

  test('neither a name nor an image: no_product', async () => {
    const result = await run({ url: PAGE_URL, date: TODAY }, { quota: true, pages: { [PAGE_URL]: page('<p>Hello</p>') } });
    expect(result.body).toEqual({ kind: 'failed', reason: 'no_product', product: { sourceUrl: PAGE_URL } });
  });

  test.each([
    ['a page on a private address', { [PAGE_URL]: page(PRODUCT_PAGE) }, 'blocked', (): Promise<string[]> => Promise.resolve(['192.168.0.10'])],
    ['a redirect to http', { [PAGE_URL]: () => new Response(null, { status: 302, headers: { location: 'http://shop.example/' } }) }, 'blocked', undefined],
    ['a page that refuses', { [PAGE_URL]: () => new Response('no', { status: 403, headers: { 'content-type': 'text/html' } }) }, 'unreachable', undefined],
    ['JSON instead of a page', { [PAGE_URL]: () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }) }, 'not_a_page', undefined],
    ['a page over 2 MB', { [PAGE_URL]: page('x', { 'content-length': String(3 * 1024 * 1024) }) }, 'too_large', undefined],
  ])('%s: %s', async (_label, pages, reason, dns) => {
    const resolveDns: ResolveDns = dns === undefined ? PUBLIC_DNS : (_host, type) => (type === 'A' ? dns() : Promise.resolve([]));
    const result = await run({ url: PAGE_URL, date: TODAY }, { quota: true, pages }, {}, resolveDns);
    expect(result.body).toEqual({ kind: 'failed', reason, product: null });
    expect(quotaCalls(result.calls)).toHaveLength(1);
  });

  test('the logs carry outcome words, never the link or its host', async () => {
    await run({ url: PAGE_URL, date: TODAY }, { quota: true, pages: { [PAGE_URL]: page(PRODUCT_PAGE), [IMAGE_URL]: image(webp()) } });
    await run({ url: 'https://evil.example/secret-path', date: TODAY }, { quota: true, pages: {} });
    await run({ url: 'http://evil.example/', date: TODAY }, { quota: true, pages: {} });
    expect(logs.map((line) => JSON.parse(line) as unknown)).toEqual([
      { outcome: 'imported', from: 'json_ld' },
      { outcome: 'link_failed', reason: 'unreachable', step: 'page' },
      { outcome: 'link_failed', reason: 'blocked', step: 'link' },
    ]);
    expect(logs.join('\n')).not.toMatch(/shop\.example|evil\.example|secret-path/);
  });
});
