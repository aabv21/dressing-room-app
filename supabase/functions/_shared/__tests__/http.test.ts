/** @jest-environment node */
// supabase/functions/_shared/__tests__/http.test.ts
import { callerOf, fetchWithDeadline, mapLimit, readBoundedText, readJson, reply, secretMatches, userIdFromJwt } from '../http.ts';
import { AUTH, base64url } from './fakeRest.ts';

const { jest } = import.meta;

const USER_ID = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const token = (claims: unknown): string =>
  `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

/** A fetch that never answers; its call ends only when the caller aborts it. */
const hanging = ((_url: RequestInfo | URL, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    });
  })) as typeof fetch;

afterEach(() => {
  jest.useRealTimers();
});

describe('fetchWithDeadline', () => {
  test('rejects with an abort once `ms` passes when the fetch never settles', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    let settled = false;
    const pending = fetchWithDeadline(hanging, 'http://slow.test/', {}, 1_000).finally(() => {
      settled = true;
    });
    const outcome = pending.then(
      () => 'resolved',
      // Under Jest's VM context, a DOMException isn't `instanceof` the test's own `Error`.
      (error: unknown) => (typeof error === 'object' && error !== null && 'name' in error ? error.name : 'other'),
    );
    await jest.advanceTimersByTimeAsync(999);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(await outcome).toBe('AbortError');
  });

  test('the deadline covers reading the body too', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    // Headers arrive, then the body stalls; like the web fetch, the abort errors the body stream.
    const stalled = ((_url: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start: (stream) => {
              init?.signal?.addEventListener('abort', () => {
                stream.error(new DOMException('The operation was aborted.', 'AbortError'));
              });
            },
          }),
        ),
      )) as typeof fetch;
    const outcome = fetchWithDeadline(stalled, 'http://slow.test/', {}, 1_000).then(
      () => 'resolved',
      () => 'rejected',
    );
    await jest.advanceTimersByTimeAsync(1_000);
    expect(await outcome).toBe('rejected');
  });

  test('answers the response, status and body intact, with the abort signal passed to fetch', async () => {
    let signal: AbortSignal | null | undefined;
    const ok = ((_url: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal;
      return Promise.resolve(new Response('{"a":1}', { status: 201, headers: { 'content-type': 'application/json' } }));
    }) as typeof fetch;

    const response = await fetchWithDeadline(ok, 'http://fast.test/', { method: 'POST' }, 1_000);

    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(await response.json()).toEqual({ a: 1 });
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  test('passes a body-less answer through', async () => {
    const empty = (() => Promise.resolve(new Response(null, { status: 204 }))) as typeof fetch;
    expect((await fetchWithDeadline(empty, 'http://fast.test/', {}, 1_000)).status).toBe(204);
  });
});

describe('callerOf', () => {
  const request = (auth?: string): Request =>
    new Request('http://functions.test/', { method: 'POST', headers: auth === undefined ? {} : { authorization: auth } });

  test('the bearer token and its user id', () => {
    const auth = `Bearer ${token({ sub: USER_ID.toUpperCase() })}`;
    expect(callerOf(request(auth))).toEqual({ auth, userId: USER_ID });
  });

  test.each([
    ['no header', undefined],
    ['a token without a sub (the anon key)', `Bearer ${token({ role: 'anon' })}`],
    ['garbage', 'Bearer nope'],
  ])('null for %s', (_label, auth) => {
    expect(callerOf(request(auth))).toBeNull();
  });
});

describe('readJson', () => {
  test('the parsed body, or null when it is not JSON', async () => {
    expect(await readJson(new Request('http://f.test/', { method: 'POST', body: '{"a":1}' }))).toEqual({ a: 1 });
    expect(await readJson(new Request('http://f.test/', { method: 'POST', body: '{"a":' }))).toBeNull();
  });
});

describe('reply', () => {
  test('answers JSON and logs only the outcome word (plus any extra words given)', async () => {
    const info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const response = reply('deleted', 200, { outcome: 'deleted' }, { revoke: 'skipped' });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/json');
      expect(await response.json()).toEqual({ outcome: 'deleted' });
      expect(info.mock.calls).toEqual([[JSON.stringify({ outcome: 'deleted', revoke: 'skipped' })]]);
    } finally {
      info.mockRestore();
    }
  });
});

describe('reply with headers', () => {
  test('adds the headers given (CORS, no-store) next to the JSON content type', () => {
    const info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const response = reply('voted', 200, {}, {}, { 'cache-control': 'no-store', vary: 'Origin' });
      expect(response.headers.get('content-type')).toBe('application/json');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('vary')).toBe('Origin');
    } finally {
      info.mockRestore();
    }
  });
});

describe('readBoundedText', () => {
  const encoder = new TextEncoder();

  /** A body streamed in `chunks`, recording how many were pulled and whether the reader gave up. */
  function streamed(chunks: readonly string[]) {
    const state = { pulled: 0, cancelled: false };
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = chunks[state.pulled];
        state.pulled += 1;
        if (next === undefined) controller.close();
        else controller.enqueue(encoder.encode(next));
      },
      cancel() {
        state.cancelled = true;
      },
    }, { highWaterMark: 0 });
    return { stream, state };
  }

  const post = (body: BodyInit | null, length: string | null): Request => {
    const init: RequestInit & { duplex?: 'half' } = {
      method: 'POST',
      body,
      ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
      headers: length === null ? {} : { 'content-length': length },
    };
    return new Request('http://functions.test/', init);
  };

  test('reads a body within the cap', async () => {
    const text = JSON.stringify({ op: 'view' });
    expect(await readBoundedText(post(text, String(encoder.encode(text).length)), 64)).toEqual({ ok: true, text });
  });

  test.each([[null], ['abc'], ['-1'], ['']])('without a numeric Content-Length (%p) the stream is still read, and still capped', async (length) => {
    const small = streamed(['{}']);
    expect(await readBoundedText(post(small.stream, length), 64)).toEqual({ ok: true, text: '{}' });
    const big = streamed(['x'.repeat(40), 'y'.repeat(40), 'never read']);
    expect(await readBoundedText(post(big.stream, length), 64)).toEqual({ ok: false, status: 413 });
    expect(big.state.cancelled).toBe(true);
  });

  test('413 when the declared length is over the cap, reading nothing', async () => {
    const { stream, state } = streamed(['x']);
    expect(await readBoundedText(post(stream, '65'), 64)).toEqual({ ok: false, status: 413 });
    expect(state.pulled).toBe(0);
  });

  test('413 once the bytes read pass the cap whatever the header said, and stops reading', async () => {
    const { stream, state } = streamed(['x'.repeat(40), 'y'.repeat(40), 'z'.repeat(40), 'never read']);
    expect(await readBoundedText(post(stream, '10'), 64)).toEqual({ ok: false, status: 413 });
    expect(state.cancelled).toBe(true);
    expect(state.pulled).toBeLessThan(4);
  });

  test('a body cut into chunks reads whole, multi-byte characters included', async () => {
    const text = '{"q":"¿Cuál?"}';
    const bytes = encoder.encode(text);
    const halves = [bytes.slice(0, 7), bytes.slice(7)];
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = halves.shift();
        if (next === undefined) controller.close();
        else controller.enqueue(next);
      },
    });
    expect(await readBoundedText(post(stream, String(bytes.length)), 64)).toEqual({ ok: true, text });
  });
});

describe('secretMatches', () => {
  test.each([
    ['the same secret', 'webhook-secret', true],
    ['a different secret', 'nope', false],
    ['one differing only in its last character', 'webhook-secreX', false],
    ['a longer one sharing the prefix', 'webhook-secret-and-more', false],
    ['no header', null, false],
  ])('%s', (_label, given, expected) => {
    expect(secretMatches(given, 'webhook-secret')).toBe(expected);
  });

  test('an unset expected secret matches nothing, not even an empty header', () => {
    expect(secretMatches('', '')).toBe(false);
  });
});

describe('userIdFromJwt', () => {
  test('reads the sub of a crafted token, lowercased', () => {
    expect(userIdFromJwt(AUTH)).toBe(USER_ID);
    expect(userIdFromJwt(`bearer ${token({ sub: USER_ID.toUpperCase() })}`)).toBe(USER_ID);
  });

  test.each([
    ['no header', null],
    ['garbage', 'garbage'],
    ['a token without the Bearer scheme', token({ sub: USER_ID })],
    ['a payload that is not JSON', `Bearer aGVhZGVy.${base64url('not json')}.sig`],
    ['a payload that is not base64', 'Bearer a.%%%.b'],
    ['a sub that is not a uuid', `Bearer ${token({ sub: 'service_role' })}`],
    ['no sub (the anon key)', `Bearer ${token({ role: 'anon' })}`],
    ['a payload that is an array', `Bearer ${token([USER_ID])}`],
  ])('%s → null', (_label, header) => {
    expect(userIdFromJwt(header)).toBeNull();
  });
});

describe('mapLimit', () => {
  test('never has more than the limit in flight and keeps the input order', async () => {
    let inFlight = 0;
    let peak = 0;
    const items = Array.from({ length: 13 }, (_, index) => index);
    const results = await mapLimit(items, 5, async (item) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, (item * 7) % 5));
      inFlight -= 1;
      return item * 2;
    });
    expect(peak).toBe(5);
    expect(results).toEqual(items.map((item) => item * 2));
  });

  test('handles fewer items than the limit, and none', async () => {
    expect(await mapLimit([1, 2], 5, (item) => Promise.resolve(item + 1))).toEqual([2, 3]);
    expect(await mapLimit([], 5, (item: number) => Promise.resolve(item))).toEqual([]);
  });
});
