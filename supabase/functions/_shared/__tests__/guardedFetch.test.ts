/** @jest-environment node */
// supabase/functions/_shared/__tests__/guardedFetch.test.ts
import {
  FETCH_DEADLINE_MS,
  guardedFetch,
  IMAGE_LIMITS,
  LINK_USER_AGENT,
  PAGE_LIMITS,
  type GuardedDeps,
} from '../guardedFetch.ts';
import type { ResolveDns } from '../linkGuard.ts';

const { jest } = import.meta;

const PUBLIC_DNS: ResolveDns = (_host, type) => Promise.resolve(type === 'A' ? ['93.184.215.14'] : []);

const html = (body = '<html><title>Shirt</title></html>', headers: Record<string, string> = {}): Response =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });

const redirect = (location: string, status = 302, headers: Record<string, string> = {}): Response =>
  new Response(null, { status, headers: { location, ...headers } });

type Call = { url: string; init: RequestInit };

/** A fetch that answers from `pages` by URL and records every call. */
function fakeFetch(pages: Record<string, () => Response>): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn = ((input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    const page = new Map(Object.entries(pages)).get(url);
    return page === undefined ? Promise.reject(new TypeError('connection refused')) : Promise.resolve(page());
  }) as typeof fetch;
  return { fetch: fetchFn, calls };
}

const deps = (fetchFn: typeof fetch, resolveDns: ResolveDns = PUBLIC_DNS): GuardedDeps => ({ fetch: fetchFn, resolveDns });
const url = (href: string): URL => new URL(href);

/** A body that sends `chunks` of `size` bytes, recording whether the reader cancelled it. */
function streamed(size: number, chunks: number, headers: Record<string, string> = {}): { response: Response; cancelled: () => boolean } {
  let cancelled = false;
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent === chunks) {
        controller.close();
        return;
      }
      sent += 1;
      controller.enqueue(new Uint8Array(size));
    },
    cancel() {
      cancelled = true;
    },
  });
  return { response: new Response(body, { status: 200, headers: { 'content-type': 'text/html', ...headers } }), cancelled: () => cancelled };
}

afterEach(() => {
  jest.useRealTimers();
});

describe('guardedFetch', () => {
  test('answers the body, its type and the final URL', async () => {
    const { fetch } = fakeFetch({ 'https://shop.example/p/1': () => html() });
    const result = await guardedFetch(url('https://shop.example/p/1'), PAGE_LIMITS, deps(fetch));
    expect(result).toEqual({
      ok: true,
      body: new TextEncoder().encode('<html><title>Shirt</title></html>'),
      type: 'text/html',
      charset: 'utf-8',
      finalUrl: url('https://shop.example/p/1'),
    });
  });

  test.each([
    ['text/html; charset=Windows-1252', 'windows-1252'],
    ['text/html;charset="ISO-8859-1"', 'iso-8859-1'],
    ['text/html', null],
  ])('the charset of %j is %j', async (type, charset) => {
    const { fetch } = fakeFetch({ 'https://shop.example/p': () => new Response('<p>', { status: 200, headers: { 'content-type': type } }) });
    const result = await guardedFetch(url('https://shop.example/p'), PAGE_LIMITS, deps(fetch));
    expect(result.ok ? result.charset : 'failed').toBe(charset);
  });

  test('sends a fixed, honest User-Agent, follows no redirect itself and sends no cookie', async () => {
    const { fetch, calls } = fakeFetch({
      'https://shop.example/p/1': () => redirect('/p/1?ref=home', 302, { 'set-cookie': 'session=abc' }),
      'https://shop.example/p/1?ref=home': () => html(),
    });
    await guardedFetch(url('https://shop.example/p/1'), PAGE_LIMITS, deps(fetch));
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.init.redirect).toBe('manual');
      expect(call.init.headers).toEqual({ 'user-agent': LINK_USER_AGENT, accept: 'text/html' });
    }
    expect(LINK_USER_AGENT).toMatch(/^DressingRoom-LinkImport\/\d+\.\d+ \(\+https:\/\//);
  });

  test('a relative Location resolves against the hop that sent it', async () => {
    const { fetch } = fakeFetch({
      'https://shop.example/a/b': () => redirect('../c', 301),
      'https://shop.example/c': () => html(),
    });
    const result = await guardedFetch(url('https://shop.example/a/b'), PAGE_LIMITS, deps(fetch));
    expect(result.ok ? result.finalUrl.href : null).toBe('https://shop.example/c');
  });

  test('three redirects are followed; a fourth is refused as unreachable', async () => {
    const chain = (length: number): Record<string, () => Response> =>
      Object.fromEntries(
        Array.from({ length: length + 1 }, (_, hop) => [
          `https://shop.example/${String(hop)}`,
          () => (hop === length ? html() : redirect(`https://shop.example/${String(hop + 1)}`)),
        ]),
      );
    await expect(guardedFetch(url('https://shop.example/0'), PAGE_LIMITS, deps(fakeFetch(chain(3)).fetch))).resolves.toMatchObject({ ok: true });
    await expect(guardedFetch(url('https://shop.example/0'), PAGE_LIMITS, deps(fakeFetch(chain(4)).fetch))).resolves.toEqual({
      ok: false,
      failure: 'unreachable',
    });
  });

  test.each([
    ['to a private IP literal', 'https://10.0.0.1/admin'],
    ['to http', 'http://shop.example/p/1'],
    ['to localhost', 'https://localhost/'],
    ['to an odd port', 'https://shop.example:8080/'],
    ['with credentials', 'https://admin:admin@shop.example/'],
  ])('a redirect %s is blocked before it is fetched', async (_label, location) => {
    const { fetch, calls } = fakeFetch({ 'https://shop.example/p/1': () => redirect(location) });
    await expect(guardedFetch(url('https://shop.example/p/1'), PAGE_LIMITS, deps(fetch))).resolves.toEqual({ ok: false, failure: 'blocked' });
    expect(calls).toHaveLength(1);
  });

  test('a redirect to a name that resolves to a private address is blocked', async () => {
    const dns: ResolveDns = (host, type) =>
      Promise.resolve(type === 'AAAA' ? [] : host === 'evil.example' ? ['127.0.0.1'] : ['93.184.215.14']);
    const { fetch, calls } = fakeFetch({ 'https://shop.example/p/1': () => redirect('https://evil.example/') });
    await expect(guardedFetch(url('https://shop.example/p/1'), PAGE_LIMITS, deps(fetch, dns))).resolves.toEqual({ ok: false, failure: 'blocked' });
    expect(calls).toHaveLength(1);
  });

  test('a first host that resolves to a metadata address is never fetched', async () => {
    const dns: ResolveDns = (_host, type) => Promise.resolve(type === 'A' ? ['169.254.169.254'] : []);
    const { fetch, calls } = fakeFetch({ 'https://meta.example/': () => html() });
    await expect(guardedFetch(url('https://meta.example/'), PAGE_LIMITS, deps(fetch, dns))).resolves.toEqual({ ok: false, failure: 'blocked' });
    expect(calls).toHaveLength(0);
  });

  test('a name with no address is unreachable', async () => {
    const { fetch } = fakeFetch({});
    const none: ResolveDns = () => Promise.reject(new Error('NotFound'));
    await expect(guardedFetch(url('https://gone.example/'), PAGE_LIMITS, deps(fetch, none))).resolves.toEqual({ ok: false, failure: 'unreachable' });
  });

  test('a redirect without a Location, an error status and a refused connection are unreachable', async () => {
    const { fetch } = fakeFetch({
      'https://shop.example/a': () => new Response(null, { status: 302 }),
      'https://shop.example/c': () => new Response('denied', { status: 403, headers: { 'content-type': 'text/html' } }),
    });
    await expect(guardedFetch(url('https://shop.example/a'), PAGE_LIMITS, deps(fetch))).resolves.toEqual({ ok: false, failure: 'unreachable' });
    await expect(guardedFetch(url('https://shop.example/c'), PAGE_LIMITS, deps(fetch))).resolves.toEqual({ ok: false, failure: 'unreachable' });
    await expect(guardedFetch(url('https://shop.example/d'), PAGE_LIMITS, deps(fetch))).resolves.toEqual({ ok: false, failure: 'unreachable' });
  });

  test.each([
    ['application/json', '{"name":"Shirt"}'],
    ['application/xhtml+xml', '<html/>'],
    ['', '<html/>'],
  ])('a page served as %j is the wrong type', async (type, body) => {
    const { fetch } = fakeFetch({ 'https://shop.example/p': () => new Response(body, { status: 200, headers: type === '' ? {} : { 'content-type': type } }) });
    await expect(guardedFetch(url('https://shop.example/p'), PAGE_LIMITS, deps(fetch))).resolves.toEqual({ ok: false, failure: 'wrong_type' });
  });

  test('an image must be a JPEG, PNG or WebP', async () => {
    const image = (type: string) => () => new Response(new Uint8Array(8), { status: 200, headers: { 'content-type': type } });
    const { fetch, calls } = fakeFetch({
      'https://cdn.example/a.webp': image('image/webp'),
      'https://cdn.example/a.svg': image('image/svg+xml'),
    });
    await expect(guardedFetch(url('https://cdn.example/a.webp'), IMAGE_LIMITS, deps(fetch))).resolves.toMatchObject({ ok: true, type: 'image/webp' });
    await expect(guardedFetch(url('https://cdn.example/a.svg'), IMAGE_LIMITS, deps(fetch))).resolves.toEqual({ ok: false, failure: 'wrong_type' });
    expect(calls[0]?.init.headers).toEqual({ 'user-agent': LINK_USER_AGENT, accept: 'image/webp,image/jpeg,image/png' });
  });

  test('a declared length over the cap is refused unread', async () => {
    const big = streamed(1024, 4, { 'content-length': String(PAGE_LIMITS.maxBytes + 1) });
    const { fetch } = fakeFetch({ 'https://shop.example/p': () => big.response });
    await expect(guardedFetch(url('https://shop.example/p'), PAGE_LIMITS, deps(fetch))).resolves.toEqual({ ok: false, failure: 'too_large' });
    expect(big.cancelled()).toBe(true);
  });

  test('a streamed body past 2 MB is cut off and cancelled', async () => {
    const endless = streamed(64 * 1024, 1_000);
    const { fetch } = fakeFetch({ 'https://shop.example/p': () => endless.response });
    await expect(guardedFetch(url('https://shop.example/p'), PAGE_LIMITS, deps(fetch))).resolves.toEqual({ ok: false, failure: 'too_large' });
    expect(endless.cancelled()).toBe(true);
    expect(PAGE_LIMITS.maxBytes).toBe(2 * 1024 * 1024);
  });

  test('exactly 2 MB is read', async () => {
    const full = streamed(64 * 1024, 32);
    const { fetch } = fakeFetch({ 'https://shop.example/p': () => full.response });
    const result = await guardedFetch(url('https://shop.example/p'), PAGE_LIMITS, deps(fetch));
    expect(result.ok ? result.body.byteLength : null).toBe(2 * 1024 * 1024);
  });

  test('a server that never answers times out at 10 s', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    const hanging = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      })) as typeof fetch;
    let settled = false;
    const pending = guardedFetch(url('https://slow.example/'), PAGE_LIMITS, deps(hanging)).finally(() => {
      settled = true;
    });
    await jest.advanceTimersByTimeAsync(FETCH_DEADLINE_MS - 1);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ ok: false, failure: 'timeout' });
    expect(FETCH_DEADLINE_MS).toBe(10_000);
  });

  test('a body that stalls mid-stream counts against the same deadline', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    let cancelled = false;
    const stalled = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('<html>'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const { fetch } = fakeFetch({ 'https://slow.example/': () => new Response(stalled, { status: 200, headers: { 'content-type': 'text/html' } }) });
    const pending = guardedFetch(url('https://slow.example/'), PAGE_LIMITS, deps(fetch));
    await jest.advanceTimersByTimeAsync(FETCH_DEADLINE_MS);
    await expect(pending).resolves.toEqual({ ok: false, failure: 'timeout' });
    expect(cancelled).toBe(true);
  });
});
