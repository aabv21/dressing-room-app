jest.mock('../../lib/supabase', () => ({ supabase: {} }));

import { fetchQuotaStatus } from '../quotaClient';

type Client = NonNullable<Parameters<typeof fetchQuotaStatus>[1]>;

function fakeClient(answer: { data: unknown; error: unknown }) {
  const rpc = jest.fn(() => Promise.resolve(answer));
  return { client: { rpc } as unknown as Client, rpc };
}

test('asks for the local day and maps each kind', async () => {
  const { client, rpc } = fakeClient({
    data: [
      { kind: 'rating', used: 3, daily_limit: 50, resets_at: null },
      { kind: 'extraction', used: 4, daily_limit: 100, resets_at: '2026-12-12T00:00:00+00:00' },
    ],
    error: null,
  });

  const status = await fetchQuotaStatus('2026-12-11', client);

  expect(rpc).toHaveBeenCalledWith('quota_status', { p_local_day: '2026-12-11' });
  expect(status).toEqual(
    new Map([
      ['rating', { used: 3, limit: 50, resetsAt: null }],
      ['extraction', { used: 4, limit: 100, resetsAt: '2026-12-12T00:00:00+00:00' }],
    ]),
  );
});

test('skips a kind this app version does not know and a malformed row', async () => {
  const { client } = fakeClient({
    data: [
      { kind: 'teleport', used: 1, daily_limit: 2, resets_at: null },
      { kind: 'stylist', used: 'x', daily_limit: 20, resets_at: null },
      { kind: 'lucky', used: 2, daily_limit: 10, resets_at: null },
    ],
    error: null,
  });

  expect(await fetchQuotaStatus('2026-12-11', client)).toEqual(new Map([['lucky', { used: 2, limit: 10, resetsAt: null }]]));
});

test('throws when the read fails', async () => {
  const { client } = fakeClient({ data: null, error: { message: 'offline' } });
  await expect(fetchQuotaStatus('2026-12-11', client)).rejects.toBeTruthy();
});
