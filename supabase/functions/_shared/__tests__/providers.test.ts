/** @jest-environment node */
// supabase/functions/_shared/__tests__/providers.test.ts
import { runClaude, runJev } from '../providers.ts';
import { ENV, fakeFetch, hanging, json } from './fakeRest.ts';

const { jest } = import.meta;

describe('runJev and runClaude', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test('runJev posts to /v1/systemone with the bearer key and returns the body', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { answers: {} }));
    expect(await runJev(ENV, fetch, { model: 'jev-latest' })).toEqual({ answers: {} });
    const [call] = calls;
    expect(call?.url.href).toBe('http://typesafe.test/v1/systemone');
    expect(call?.headers.get('authorization')).toBe(`Bearer ${ENV.typesafeApiKey}`);
    expect(call?.headers.get('content-type')).toBe('application/json');
    expect(JSON.parse(call?.body ?? '')).toEqual({ model: 'jev-latest' });
  });

  test('runJev answers null on a non-2xx answer or a network error', async () => {
    expect(await runJev(ENV, fakeFetch(() => json(429, { error: 'rate_limited' })).fetch, {})).toBeNull();
    expect(await runJev(ENV, fakeFetch(() => Promise.reject(new TypeError('fetch failed'))).fetch, {})).toBeNull();
  });

  test('runJev is aborted after 10 s', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    const { fetch } = fakeFetch(hanging);
    let settled = false;
    const pending = runJev(ENV, fetch, {}).then((value) => {
      settled = true;
      return value;
    });
    await jest.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(await pending).toBeNull();
  });

  test('runClaude posts to /v1/messages with the API key and is aborted after 20 s', async () => {
    const ok = fakeFetch(() => json(200, { content: [] }));
    expect(await runClaude(ENV, ok.fetch, { model: 'claude-haiku-5-5' })).toEqual({ content: [] });
    const [call] = ok.calls;
    expect(call?.url.href).toBe('http://anthropic.test/v1/messages');
    expect(call?.headers.get('x-api-key')).toBe(ENV.anthropicApiKey);
    expect(call?.headers.get('anthropic-version')).toBe('2023-06-01');

    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    const { fetch } = fakeFetch(hanging);
    let settled = false;
    const pending = runClaude(ENV, fetch, {}).then((value) => {
      settled = true;
      return value;
    });
    await jest.advanceTimersByTimeAsync(19_999);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(await pending).toBeNull();
  });

  test('runClaude takes a shorter timeout', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    const { fetch } = fakeFetch(hanging);
    let settled = false;
    const pending = runClaude(ENV, fetch, {}, 5_000).then((value) => {
      settled = true;
      return value;
    });
    await jest.advanceTimersByTimeAsync(4_999);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(await pending).toBeNull();
  });
});
