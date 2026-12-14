// Creating a poll: upload the images, call poll-create, keep the link's token; undo the uploads on a refusal.
import { createPoll, type CreatePollSteps } from '../createPoll';

jest.mock('../../lib/supabase', () => ({ supabase: {} }));

const INPUT = {
  userId: 'user-1',
  pollId: '50000000-0000-4000-8000-000000000001',
  question: 'which_one' as const,
  hours: 24,
  day: '2026-12-14',
  images: [new Uint8Array([1]), new Uint8Array([2])],
  retry: false,
};
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv';

function steps(overrides: Partial<CreatePollSteps> = {}) {
  const calls: string[] = [];
  const all: CreatePollSteps = {
    upload: jest.fn((_user: string, _poll: string, images: readonly Uint8Array<ArrayBuffer>[]) => {
      calls.push(`upload ${String(images.length)}`);
      return Promise.resolve('ok' as const);
    }),
    find: jest.fn(() => {
      calls.push('find');
      return Promise.resolve(false);
    }),
    invoke: jest.fn((body: Record<string, unknown>) => {
      calls.push(`invoke ${JSON.stringify(body)}`);
      return Promise.resolve({ ok: true as const, result: { pollId: INPUT.pollId, token: TOKEN, expiresAt: '2026-12-15T12:00:00Z' } });
    }),
    store: jest.fn(() => {
      calls.push('store');
    }),
    cleanup: jest.fn((_user: string, _poll: string, count: number) => {
      calls.push(`cleanup ${String(count)}`);
      return Promise.resolve();
    }),
    ...overrides,
  };
  return { all, calls };
}

test('uploads, asks poll-create for the options, the question, the hours and the day, then keeps the token', async () => {
  const { all, calls } = steps();
  expect(await createPoll(INPUT, all)).toEqual({ ok: true, pollId: INPUT.pollId, token: TOKEN });
  expect(calls).toEqual([
    'upload 2',
    `invoke ${JSON.stringify({ pollId: INPUT.pollId, question: 'which_one', options: 2, hours: 24, day: '2026-12-14' })}`,
    'store',
  ]);
  expect(all.store).toHaveBeenCalledWith('user-1', INPUT.pollId, TOKEN);
});

test('an upload that never got an answer removes what went up, asks nothing, and is worth a retry with the same id', async () => {
  const { all, calls } = steps({ upload: jest.fn(() => Promise.resolve('network' as const)) });
  expect(await createPoll(INPUT, all)).toEqual({ ok: false, error: 'network', unclear: true });
  expect(all.upload).toHaveBeenCalledTimes(1);
  expect(calls).toEqual(['cleanup 2']);
});

test('an upload Storage refused says so, not "no connection"', async () => {
  const { all, calls } = steps({ upload: jest.fn(() => Promise.resolve('refused' as const)) });
  expect(await createPoll(INPUT, all)).toEqual({ ok: false, error: 'upload_refused', unclear: false });
  expect(all.upload).toHaveBeenCalledTimes(1);
  expect(calls).toEqual(['cleanup 2']);
});

test.each([['over_quota'], ['disabled'], ['images_missing'], ['unknown']] as const)('a refusal (%s) removes the images', async (error) => {
  const { all, calls } = steps({ invoke: jest.fn(() => Promise.resolve({ ok: false as const, error })) });
  expect(await createPoll(INPUT, all)).toEqual({ ok: false, error, unclear: false });
  expect(calls.at(-1)).toBe('cleanup 2');
});

test.each([['network'], ['server']] as const)('an unclear answer (%s) keeps the images: the poll may exist', async (error) => {
  const { all, calls } = steps({ invoke: jest.fn(() => Promise.resolve({ ok: false as const, error })) });
  expect(await createPoll(INPUT, all)).toEqual({ ok: false, error, unclear: true });
  expect(calls.some((call) => call.startsWith('cleanup'))).toBe(false);
});

describe('a retry after an unclear answer', () => {
  const RETRY = { ...INPUT, retry: true };

  test('opens the poll the first try made, without a second one or a second quota use', async () => {
    const { all, calls } = steps({ find: jest.fn(() => Promise.resolve(true)) });
    expect(await createPoll(RETRY, all)).toEqual({ ok: true, pollId: INPUT.pollId, token: null });
    expect(calls).toEqual([]);
    expect(all.find).toHaveBeenCalledWith(INPUT.pollId);
  });

  test('reuses the id when the first try made nothing, clearing every old upload first', async () => {
    const { all, calls } = steps();
    expect(await createPoll(RETRY, all)).toEqual({ ok: true, pollId: INPUT.pollId, token: TOKEN });
    expect(calls).toEqual(['find', 'cleanup 4', 'upload 2', expect.stringContaining(`"pollId":"${INPUT.pollId}"`) as unknown, 'store']);
  });

  test("stays unclear when it can't tell", async () => {
    const { all, calls } = steps({ find: jest.fn(() => Promise.resolve(null)) });
    expect(await createPoll(RETRY, all)).toEqual({ ok: false, error: 'network', unclear: true });
    expect(calls).toEqual([]);
  });
});
