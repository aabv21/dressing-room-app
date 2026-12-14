// poll-create's answers as the app reads them (the table and Storage calls run against the stack in
// integration/polls.int.test.ts).
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';

import { invokePollCreate, pollImagePath } from '../pollRepository';

jest.mock('../../lib/supabase', () => ({ supabase: {} }));

type Invoke = () => Promise<{ data: unknown; error: unknown }>;
const clientOf = (invoke: Invoke) => {
  const fn = jest.fn(invoke);
  return { client: { functions: { invoke: fn } } as unknown as Parameters<typeof invokePollCreate>[1], invoke: fn };
};

const BODY = { pollId: '50000000-0000-4000-8000-000000000001', question: 'which_one', options: 2, hours: 24, day: '2026-12-14' };
const ANSWER = { pollId: BODY.pollId, token: 'AbCdEfGhIjKlMnOpQrStUv', expiresAt: '2026-12-15T12:00:00Z' };

test('the image path under the user’s own folder, so account deletion sweeps it', () => {
  expect(pollImagePath('user-1', 'poll-1', 2)).toBe('user-1/polls/poll-1/2.webp');
});

test('answers the created poll and its token', async () => {
  const { client, invoke } = clientOf(() => Promise.resolve({ data: ANSWER, error: null }));
  expect(await invokePollCreate(BODY, client)).toEqual({ ok: true, result: ANSWER });
  expect(invoke).toHaveBeenCalledWith('poll-create', { body: BODY });
});

test.each([
  [429, 'over_quota'],
  [403, 'disabled'],
  [409, 'images_missing'],
  [500, 'unknown'],
] as const)('%i is %s', async (status, error) => {
  const { client } = clientOf(() => Promise.resolve({ data: null, error: new FunctionsHttpError(new Response(null, { status })) }));
  expect(await invokePollCreate(BODY, client)).toEqual({ ok: false, error });
});

test('no answer at all is network; an answer of another shape is unknown', async () => {
  expect(await invokePollCreate(BODY, clientOf(() => Promise.resolve({ data: null, error: new FunctionsFetchError(new TypeError('x')) })).client)).toEqual({
    ok: false,
    error: 'network',
  });
  expect(await invokePollCreate(BODY, clientOf(() => Promise.reject(new TypeError('offline'))).client)).toEqual({ ok: false, error: 'network' });
  expect(await invokePollCreate(BODY, clientOf(() => Promise.resolve({ data: { ...ANSWER, token: 'short' }, error: null })).client)).toEqual({
    ok: false,
    error: 'unknown',
  });
});
