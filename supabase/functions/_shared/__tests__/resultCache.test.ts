/** @jest-environment node */
// supabase/functions/_shared/__tests__/resultCache.test.ts
import { cacheFresh, cacheGet, cachePut, cacheRead, sha256Hex } from '../resultCache.ts';
import { ENV, fakeFetch, json, USER_ID } from './fakeRest.ts';

const { jest } = import.meta;

describe('sha256Hex', () => {
  test('hashes with SHA-256 to lowercase hex', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('the result caches', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test('cacheGet returns the cached result, null on a miss or an error', async () => {
    const hit = fakeFetch(() => json(200, [{ result: { score: 80 } }]));
    expect(await cacheGet(ENV, hit.fetch, 'rating_cache', USER_ID, 'abc')).toEqual({ score: 80 });
    const [call] = hit.calls;
    expect(call?.url.pathname).toBe('/rest/v1/rating_cache');
    expect(call?.url.searchParams.get('user_id')).toBe(`eq.${USER_ID}`);
    expect(call?.url.searchParams.get('cache_key')).toBe('eq.abc');
    expect(call?.headers.get('apikey')).toBe(ENV.serviceRoleKey);

    expect(await cacheGet(ENV, fakeFetch(() => json(200, [])).fetch, 'lucky_cache', USER_ID, 'abc')).toBeNull();
    expect(await cacheGet(ENV, fakeFetch(() => json(500, {})).fetch, 'rating_cache', USER_ID, 'abc')).toBeNull();
    expect(call?.url.searchParams.get('select')).toBe('result,created_at');
  });

  test('a degraded entry is a hit for an hour, then a miss; any other entry never expires', async () => {
    const now = Date.parse('2026-11-08T10:00:00Z');
    jest.useFakeTimers({ now, doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    const minutesAgo = (minutes: number): string => new Date(now - minutes * 60_000).toISOString();
    const entry = (result: unknown, createdAt: unknown) =>
      fakeFetch(() => json(200, [{ result, created_at: createdAt }])).fetch;
    const degraded = { score: 70, degraded: true };

    expect(await cacheGet(ENV, entry(degraded, minutesAgo(59)), 'rating_cache', USER_ID, 'k')).toEqual(degraded);
    expect(await cacheGet(ENV, entry(degraded, minutesAgo(61)), 'rating_cache', USER_ID, 'k')).toBeNull();
    expect(await cacheGet(ENV, entry(degraded, null), 'lucky_cache', USER_ID, 'k')).toBeNull();
    const fine = { score: 80, degraded: false };
    expect(await cacheGet(ENV, entry(fine, minutesAgo(5 * 24 * 60)), 'rating_cache', USER_ID, 'k')).toEqual(fine);
    expect(await cacheGet(ENV, entry({ score: 80 }, minutesAgo(5 * 24 * 60)), 'rating_cache', USER_ID, 'k')).toEqual({
      score: 80,
    });
  });

  test('with a max age (For you\'s read), any entry older than it (or of unknown age) is stale', async () => {
    const now = Date.parse('2026-11-08T10:00:00Z');
    const daysAgo = (days: number): string => new Date(now - days * 86_400_000).toISOString();
    const week = 7 * 86_400_000;
    const fresh = async (result: unknown, createdAt: unknown): Promise<unknown> => {
      const row = await cacheRead(ENV, fakeFetch(() => json(200, [{ result, created_at: createdAt }])).fetch, 'for_you_cache', USER_ID, 'k');
      return row !== null && cacheFresh(row, now, week) ? row.result : null;
    };
    const fine = { ideas: [], degraded: false };

    expect(await fresh(fine, daysAgo(6.9))).toEqual(fine);
    expect(await fresh(fine, daysAgo(7.1))).toBeNull();
    expect(await fresh(fine, null)).toBeNull();
    // The degraded hour still applies inside the max age.
    expect(await fresh({ ideas: [], degraded: true }, daysAgo(0.5))).toBeNull();
  });

  test('cacheRead returns the stored row with its age whatever it is, null on a miss or an error', async () => {
    const createdAt = '2026-10-01T10:00:00.000Z';
    const old = fakeFetch(() => json(200, [{ result: { degraded: true }, created_at: createdAt }]));
    expect(await cacheRead(ENV, old.fetch, 'for_you_cache', USER_ID, 'k')).toEqual({
      result: { degraded: true },
      createdAt: Date.parse(createdAt),
    });
    expect(old.calls[0]?.url.pathname).toBe('/rest/v1/for_you_cache');
    const unknownAge = fakeFetch(() => json(200, [{ result: { ideas: [] }, created_at: 'nope' }]));
    expect(await cacheRead(ENV, unknownAge.fetch, 'for_you_cache', USER_ID, 'k')).toEqual({ result: { ideas: [] }, createdAt: null });
    expect(await cacheRead(ENV, fakeFetch(() => json(200, [])).fetch, 'for_you_cache', USER_ID, 'k')).toBeNull();
    expect(await cacheRead(ENV, fakeFetch(() => json(500, {})).fetch, 'for_you_cache', USER_ID, 'k')).toBeNull();
  });

  test('cachePut upserts with the service role and reports failure instead of throwing', async () => {
    const ok = fakeFetch(() => new Response(null, { status: 201 }));
    const now = Date.parse('2026-11-08T10:00:00Z');
    expect(await cachePut(ENV, ok.fetch, 'rating_cache', USER_ID, 'abc', { score: 80 }, now)).toBe(true);
    const [call] = ok.calls;
    expect(call?.method).toBe('POST');
    expect(call?.headers.get('prefer')).toContain('resolution=merge-duplicates');
    // created_at is sent so a recomputed entry restarts its age (the upsert only updates sent columns).
    expect(JSON.parse(call?.body ?? '')).toEqual({
      user_id: USER_ID,
      cache_key: 'abc',
      result: { score: 80 },
      created_at: '2026-11-08T10:00:00.000Z',
    });

    const failing = fakeFetch(() => Promise.reject(new TypeError('fetch failed')));
    expect(await cachePut(ENV, failing.fetch, 'lucky_cache', USER_ID, 'abc', {})).toBe(false);
  });
});
