const mockSession: { current: { userId: string; email: string | null } | null } = { current: { userId: 'user-1', email: null } };
jest.mock('../supabase', () => ({
  supabase: {},
  SUPABASE_ANON_KEY: 'anon-key',
  readStoredSession: () => mockSession.current,
}));

jest.mock('../appVersion', () => ({
  installedVersion: () => '1.2.0',
  runningUpdate: () => ({ updateId: '3f2a9c1b-0000-4000-8000-000000000000', channel: 'preview', embedded: false }),
}));

import Storage from 'expo-sqlite/kv-store';

import {
  ERROR_QUEUE_KEY,
  MAX_QUEUED_REPORTS,
  flushErrorReports,
  installGlobalErrorHandler,
  reportError,
  scrub,
  setReportRoute,
  type ReportClient,
} from '../errorReport';
import { kvGet, kvRemove } from '../kv';

type Args = Record<string, unknown>;
type Answer = { data: null; error: { message: string; code?: string } | null; status?: number };
type Session = { access_token: string; user: { id: string } } | null;

const sessionOf = (userId: string | null): Session => (userId === null ? null : { access_token: `token-${userId}`, user: { id: userId } });

/**
 * A supabase-js stand-in: `auth.getSession()` follows `mockSession` (or `sessions`, one per call), and
 * each `report_client_error` call is recorded, with the headers set on it, once it's awaited.
 */
function fakeClient(
  answer: (args: Args) => Promise<Answer> = () => Promise.resolve({ data: null, error: null, status: 204 }),
  sessions?: Session[],
) {
  const calls: Args[] = [];
  const headers: Record<string, string>[] = [];
  const queue = sessions === undefined ? undefined : [...sessions];
  const client = {
    auth: {
      getSession: jest.fn(() => {
        const session = queue === undefined ? sessionOf(mockSession.current?.userId ?? null) : (queue.shift() ?? null);
        return Promise.resolve({ data: { session }, error: null });
      }),
    },
    rpc: jest.fn((name: string, args: Args) => {
      expect(name).toBe('report_client_error');
      const set = new Map<string, string>();
      const builder = {
        setHeader(key: string, value: string) {
          set.set(key, value);
          return builder;
        },
        then(resolve: (value: Answer) => unknown, reject: (reason: unknown) => unknown) {
          calls.push(args);
          headers.push(Object.fromEntries(set));
          return answer(args).then(resolve, reject);
        },
      };
      return builder;
    }),
  };
  return { client: client as unknown as ReportClient, calls, headers, rpc: client.rpc, getSession: client.auth.getSession };
}

const offline = (): Promise<Answer> => Promise.reject(new TypeError('Network request failed'));

function queued(): { userId: string | null; message: string }[] {
  const raw = kvGet(ERROR_QUEUE_KEY);
  return raw === null ? [] : (JSON.parse(raw) as { userId: string | null; message: string }[]);
}

beforeEach(() => {
  kvRemove(ERROR_QUEUE_KEY);
  mockSession.current = { userId: 'user-1', email: null };
  setReportRoute(null);
});

describe('scrub', () => {
  test('replaces email addresses', () => {
    expect(scrub('no user ana.maria+test@example.co for that')).toBe('no user [email] for that');
  });

  test('replaces bearer tokens, JWTs and Expo push tokens', () => {
    expect(scrub('Authorization: Bearer abc.def-ghi')).toBe('Authorization: Bearer [token]');
    // Joined at run time: a whole JWT literal trips the secret scanners.
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'c2lnbmF0dXJl'].join('.');
    expect(scrub(`jwt ${jwt} here`)).toBe('jwt [token] here');
    expect(scrub('push to ExponentPushToken[xxxxyyyy] failed')).toBe('push to [token] failed');
  });

  test('replaces secret query values and long hex or base64url runs', () => {
    expect(scrub('GET /object/sign/x?token=abc123&width=3')).toBe('GET /object/sign/x?token=[token]&width=3');
    expect(scrub('apikey=sb_publishable_xyz password=hunter2')).toBe('apikey=[token] password=[token]');
    expect(scrub(`secret ${'1a'.repeat(32)} end`)).toBe('secret [token] end');
    expect(scrub(`signed ${'A'.repeat(20)}_${'b'.repeat(20)} end`)).toBe('signed [token] end');
  });

  test('replaces credentials in JSON fields', () => {
    expect(scrub('body {"password":"hunter 2","token": "abc", "refresh_token":"r1","access_token" : "a\\"b","secret":"s","name":"Ana"}')).toBe(
      'body {"password":"[token]","token":"[token]", "refresh_token":"[token]","access_token":"[token]","secret":"[token]","name":"Ana"}',
    );
  });

  test('keeps stack frames, ids and ordinary words', () => {
    const frame = 'at ClosetGrid (http://192.168.0.5:8081/index.bundle?platform=android&dev=true:1234:56)';
    expect(scrub(frame)).toBe(frame);
    expect(scrub('garment 6f1c2b3a-1111-4222-8333-944445555666 not found')).toBe('garment 6f1c2b3a-1111-4222-8333-944445555666 not found');
  });
});

describe('reportError', () => {
  test('sends the scrubbed, truncated message and stack with the route and the platform', async () => {
    const { client, calls } = fakeClient();
    setReportRoute('/garment/abc');
    const error = new TypeError(`bad value for ana@example.com${' word'.repeat(150)}`);
    error.stack = `TypeError: bad\n    at Today (index.bundle:1:2)\n${'    at frame (index.bundle:3:4)\n'.repeat(200)}`;

    await reportError(error, client);

    expect(calls).toHaveLength(1);
    const args = calls[0] ?? {};
    expect(args.p_message).toMatch(/^TypeError: bad value for \[email\]( word)+/);
    expect(String(args.p_message)).toHaveLength(500);
    expect(String(args.p_stack)).toHaveLength(4000);
    expect(String(args.p_stack)).toMatch(/^TypeError: bad\n {4}at Today \(index\.bundle:1:2\)/);
    expect(args.p_route).toBe('/garment/abc');
    expect(args.p_app_version).toBe('1.2.0');
    expect(args.p_update_id).toBe('3f2a9c1b-0000-4000-8000-000000000000');
    // Jest's React Native has no OS version, so only the OS is sent.
    expect(args.p_platform).toBe('ios');
    expect(queued()).toEqual([]);
  });

  test('reports a thrown value that is not an Error by its string form', async () => {
    const { client, calls } = fakeClient();

    await reportError('plain string', client);
    await reportError({ code: 42 }, client);
    await reportError(undefined, client);
    await reportError(Symbol('s'), client);

    expect(calls.map((args) => [args.p_message, args.p_stack])).toEqual([
      ['plain string', null],
      ['{"code":42}', null],
      ['undefined', null],
      ['[symbol]', null],
    ]);
  });

  test('keeps a report that could not be sent and sends it once on the next flush', async () => {
    const failing = fakeClient(offline);
    await reportError(new Error('while offline'), failing.client);
    expect(queued().map((entry) => entry.message)).toEqual(['Error: while offline']);

    const online = fakeClient();
    await flushErrorReports(online.client);
    await flushErrorReports(online.client);

    expect(online.calls.map((args) => args.p_message)).toEqual(['Error: while offline']);
    expect(queued()).toEqual([]);
  });

  test('an error answer keeps the report too', async () => {
    const refusing = fakeClient(() => Promise.resolve({ data: null, error: { message: 'Could not find the function' } }));

    await reportError(new Error('before the migration'), refusing.client);

    expect(queued()).toHaveLength(1);
  });

  test('a cut through an emoji drops its first half, lone surrogates become U+FFFD and NUL goes', async () => {
    const { client, calls } = fakeClient();
    const upToCut = `${'word '.repeat(99)}abcd`;
    await reportError(`${upToCut}\u{1F600} more`, client);
    await reportError('bad \uD800 here \uDC00 and nul\u0000end', client);

    expect(calls[0]?.p_message).toBe(upToCut);
    expect(calls[1]?.p_message).toBe('bad \uFFFD here \uFFFD and nulend');
  });

  test('the stack is made well-formed the same way', async () => {
    const { client, calls } = fakeClient();
    const error = new Error('x');
    // 3,999 units, then an emoji the 4,000-unit cut splits.
    error.stack = `${'at frame\n'.repeat(444)}abc\u{1F600}`;
    await reportError(error, client);
    const stack = String(calls[0]?.p_stack);
    expect(stack).toHaveLength(3999);
    expect(stack.endsWith('abc')).toBe(true);
    expect(/[\uD800-\uDFFF]/.test(stack)).toBe(false);
  });

  test('a report the server rejects as malformed is dropped, and the ones after it are still sent', async () => {
    for (const message of ['poisoned', 'good one', 'good two']) await reportError(new Error(message), fakeClient(offline).client);

    const { client, calls } = fakeClient((args) =>
      Promise.resolve(
        args.p_message === 'Error: poisoned'
          ? { data: null, error: { code: 'PGRST102', message: 'Empty or invalid json' }, status: 400 }
          : { data: null, error: null, status: 204 },
      ),
    );
    await flushErrorReports(client);

    expect(calls.map((args) => args.p_message)).toEqual(['Error: poisoned', 'Error: good one', 'Error: good two']);
    expect(queued()).toEqual([]);
  });

  test.each([
    ['a data exception (22P05)', 'dropped', { code: '22P05', message: 'unsupported Unicode escape sequence' }, 400],
    ['a payload too large', 'dropped', { code: '', message: 'Payload Too Large' }, 413],
    ['the function missing (an older schema)', 'kept', { code: 'PGRST202', message: 'Could not find the function' }, 404],
    ['an expired token', 'kept', { code: 'PGRST301', message: 'JWT expired' }, 401],
    ['a server error', 'kept', { code: '', message: 'Bad Gateway' }, 502],
    ['too many requests', 'kept', { code: '', message: 'Too Many Requests' }, 429],
  ])('%s: the report is %s', async (_name, outcome, error, status) => {
    await reportError(new Error('one'), fakeClient(offline).client);
    await flushErrorReports(fakeClient(() => Promise.resolve({ data: null, error, status })).client);
    expect(queued()).toHaveLength(outcome === 'kept' ? 1 : 0);
  });

  test("each send carries the token of the session it was checked against, and a switch mid-flush drops the rest of A's", async () => {
    for (const message of ['first', 'second']) await reportError(new Error(message), fakeClient(offline).client);

    // The session is read before each entry: A for the first, B for the second.
    const { client, calls, headers } = fakeClient(undefined, [sessionOf('user-1'), sessionOf('user-2')]);
    await flushErrorReports(client);

    expect(calls.map((args) => args.p_message)).toEqual(['Error: first']);
    expect(headers[0]).toEqual({ Authorization: 'Bearer token-user-1' });
    expect(queued()).toEqual([]);
  });

  test('a signed-out report is sent with the anon key, never a session that appeared meanwhile', async () => {
    mockSession.current = null;
    await reportError(new Error('on Welcome'), fakeClient(offline).client);
    const { client, headers } = fakeClient();
    await flushErrorReports(client);
    expect(headers).toEqual([{ Authorization: 'Bearer anon-key' }]);
  });

  test('a session that cannot be read (offline refresh) keeps the reports for later', async () => {
    await reportError(new Error('kept'), fakeClient(offline).client);
    const { client, rpc, getSession } = fakeClient();
    getSession.mockResolvedValueOnce({ data: { session: null }, error: { message: 'Failed to fetch' } } as never);
    await flushErrorReports(client);
    expect(rpc).not.toHaveBeenCalled();
    expect(queued()).toHaveLength(1);
  });

  test('the queue keeps the newest reports', async () => {
    const { client } = fakeClient(offline);
    for (let i = 0; i < MAX_QUEUED_REPORTS + 3; i += 1) await reportError(new Error(`crash ${String(i)}`), client);

    const messages = queued().map((entry) => entry.message);
    expect(messages).toHaveLength(MAX_QUEUED_REPORTS);
    expect(messages[0]).toBe('Error: crash 3');
    expect(messages.at(-1)).toBe(`Error: crash ${String(MAX_QUEUED_REPORTS + 2)}`);
  });

  test("another account's queued report is dropped, not sent under this session", async () => {
    await reportError(new Error("A's crash"), fakeClient(offline).client);
    mockSession.current = { userId: 'user-2', email: null };

    const { client, calls } = fakeClient();
    await flushErrorReports(client);

    expect(calls).toEqual([]);
    expect(queued()).toEqual([]);
  });

  test('a signed-out report stays signed out', async () => {
    mockSession.current = null;
    await reportError(new Error('on Welcome'), fakeClient(offline).client);
    expect(queued()).toEqual([expect.objectContaining({ userId: null, message: 'Error: on Welcome' })]);
  });

  test('two overlapping flushes send each report once', async () => {
    await reportError(new Error('first'), fakeClient(offline).client);
    await reportError(new Error('second'), fakeClient(offline).client);

    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { client, calls } = fakeClient(async () => {
      await gate;
      return { data: null, error: null };
    });
    const one = flushErrorReports(client);
    const two = flushErrorReports(client);
    release();
    await Promise.all([one, two]);

    expect(calls.map((args) => args.p_message)).toEqual(['Error: first', 'Error: second']);
    expect(queued()).toEqual([]);
  });

  test('never rejects: a throwing client or a throwing kv write is swallowed', async () => {
    const throwing = {
      auth: { getSession: () => Promise.resolve({ data: { session: sessionOf('user-1') }, error: null }) },
      rpc: () => {
        throw new Error('sync throw');
      },
    } as unknown as ReportClient;
    await expect(reportError(new Error('a'), throwing)).resolves.toBeUndefined();

    const setItem = jest.spyOn(Storage, 'setItemSync').mockImplementation(() => {
      throw new Error('disk full');
    });
    const { client, calls } = fakeClient();
    await expect(reportError(new Error('b'), client)).resolves.toBeUndefined();
    // Not queued, so it's sent straight away.
    expect(calls.map((args) => args.p_message)).toEqual(['Error: b']);
    setItem.mockRestore();
  });
});

describe('installGlobalErrorHandler', () => {
  type Handler = (error: unknown, isFatal?: boolean) => void;

  function fakeErrorUtils(previous: Handler) {
    let handler = previous;
    return {
      getGlobalHandler: () => handler,
      setGlobalHandler: jest.fn((next: Handler) => {
        handler = next;
      }),
      fire: (error: unknown, isFatal?: boolean) => {
        handler(error, isFatal);
      },
    };
  }

  test('queues the report before calling the previous handler with the same arguments', () => {
    const order: string[] = [];
    const previous = jest.fn(() => {
      order.push(`previous:${String(queued().length)}`);
    });
    const utils = fakeErrorUtils(previous);
    installGlobalErrorHandler(utils);

    const error = new Error('fatal');
    utils.fire(error, true);

    expect(previous).toHaveBeenCalledWith(error, true);
    // Already in kv when the default handler may end the process.
    expect(order).toEqual(['previous:1']);
  });

  test('installing twice wraps the handler once', () => {
    const utils = fakeErrorUtils(jest.fn());
    installGlobalErrorHandler(utils);
    installGlobalErrorHandler(utils);
    expect(utils.setGlobalHandler).toHaveBeenCalledTimes(1);
  });

  test("a value that can't be turned into text still reaches the previous handler", () => {
    const previous = jest.fn();
    const utils = fakeErrorUtils(previous);
    installGlobalErrorHandler(utils);
    const hostile = {
      toJSON: () => {
        throw new Error('no JSON');
      },
      toString: () => {
        throw new Error('no string');
      },
    };

    expect(() => {
      utils.fire(hostile, false);
    }).not.toThrow();
    expect(previous).toHaveBeenCalledWith(hostile, false);
  });
});
