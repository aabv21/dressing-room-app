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
};
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv';

function steps(overrides: Partial<CreatePollSteps> = {}) {
  const calls: string[] = [];
  const all: CreatePollSteps = {
    upload: jest.fn((_user: string, _poll: string, images: readonly Uint8Array<ArrayBuffer>[]) => {
      calls.push(`upload ${String(images.length)}`);
      return Promise.resolve(true);
    }),
    invoke: jest.fn((body: Record<string, unknown>) => {
      calls.push(`invoke ${JSON.stringify(body)}`);
      return Promise.resolve({ ok: true as const, result: { pollId: INPUT.pollId, token: TOKEN, expiresAt: '2026-12-15T12:00:00Z' } });
    }),
    store: jest.fn(() => {
      calls.push('store');
    }),
    cleanup: jest.fn(() => {
      calls.push('cleanup');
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

test('a failed upload removes what went up and asks nothing', async () => {
  const { all, calls } = steps({ upload: jest.fn(() => Promise.resolve(false)) });
  expect(await createPoll(INPUT, all)).toEqual({ ok: false, error: 'network' });
  expect(calls).toEqual(['cleanup']);
});

test.each([['over_quota'], ['disabled'], ['images_missing'], ['unknown']] as const)('a refusal (%s) removes the images', async (error) => {
  const { all, calls } = steps({ invoke: jest.fn(() => Promise.resolve({ ok: false as const, error })) });
  expect(await createPoll(INPUT, all)).toEqual({ ok: false, error });
  expect(calls.at(-1)).toBe('cleanup');
});

test('a lost answer keeps the images: the poll may exist, and its row is what the sweep removes them by', async () => {
  const { all, calls } = steps({ invoke: jest.fn(() => Promise.resolve({ ok: false as const, error: 'network' as const })) });
  expect(await createPoll(INPUT, all)).toEqual({ ok: false, error: 'network' });
  expect(calls).not.toContain('cleanup');
});
