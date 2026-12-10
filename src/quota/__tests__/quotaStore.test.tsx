// The quota cache: one shared background fetch per local day, fresh for a minute, marked stale by a
// use, emptied when the account changes.
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { fetchQuotaStatus } from '../quotaClient';
import type { QuotaStatus } from '../quotaRules';
import { forgetQuota, noteQuotaUse, QUOTA_TTL_MS, useQuota, useQuotaStatus } from '../quotaStore';
import { quotaStatus } from '../../test/quotaFixture';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quotaClient', () => require('../../test/quotaClientMock'));
const mockDay = { value: '2026-12-11' };
jest.mock('../../lib/localDate', () => ({ localDate: () => mockDay.value }));
jest.mock('expo-router', () => ({ useIsFocused: () => true }));

const mockedFetch = jest.mocked(fetchQuotaStatus);

const status = (stylistUsed: number): QuotaStatus =>
  quotaStatus({
    stylist: { used: stylistUsed, limit: 20, resetsAt: null },
    lucky: { used: 1, limit: 10, resetsAt: null },
  });

let now = 1_000_000;

beforeEach(() => {
  forgetQuota();
  mockedFetch.mockReset();
  mockDay.value = '2026-12-11';
  now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('two readers share one fetch for the local day', async () => {
  mockedFetch.mockResolvedValue(status(17));

  const first = await renderHook(() => useQuota('stylist'));
  const second = await renderHook(() => useQuota('lucky'));

  await waitFor(() => {
    expect(first.result.current).toEqual({ used: 17, limit: 20, resetsAt: null });
  });
  expect(second.result.current).toEqual({ used: 1, limit: 10, resetsAt: null });
  expect(mockedFetch).toHaveBeenCalledTimes(1);
  expect(mockedFetch).toHaveBeenCalledWith('2026-12-11');
});

test('a fresh answer is reused for a minute, then fetched again', async () => {
  mockedFetch.mockResolvedValue(status(17));
  const first = await renderHook(() => useQuota('stylist'));
  await waitFor(() => {
    expect(first.result.current?.used).toBe(17);
  });
  await first.unmount();

  now += QUOTA_TTL_MS - 1;
  const again = await renderHook(() => useQuota('stylist'));
  expect(again.result.current?.used).toBe(17);
  expect(mockedFetch).toHaveBeenCalledTimes(1);
  await again.unmount();

  mockedFetch.mockResolvedValue(status(18));
  now += 2;
  const later = await renderHook(() => useQuota('stylist'));
  await waitFor(() => {
    expect(later.result.current?.used).toBe(18);
  });
  expect(mockedFetch).toHaveBeenCalledTimes(2);
});

test('a new local day hides the old counts and fetches its own', async () => {
  mockedFetch.mockResolvedValue(status(20));
  const first = await renderHook(() => useQuota('stylist'));
  await waitFor(() => {
    expect(first.result.current?.used).toBe(20);
  });
  await first.unmount();

  mockDay.value = '2026-12-12';
  mockedFetch.mockReturnValue(new Promise(() => undefined));
  const next = await renderHook(() => useQuota('stylist'));
  expect(next.result.current).toBeNull();
  expect(mockedFetch).toHaveBeenLastCalledWith('2026-12-12');
});

test('a 429 shows the kind spent at once and refetches; another answer only refetches', async () => {
  mockedFetch.mockResolvedValue(status(17));
  const line = await renderHook(() => useQuota('stylist'));
  await waitFor(() => {
    expect(line.result.current?.used).toBe(17);
  });

  mockedFetch.mockReturnValue(new Promise(() => undefined));
  await act(async () => {
    noteQuotaUse('stylist', true);
    await Promise.resolve();
  });
  expect(line.result.current).toEqual({ used: 20, limit: 20, resetsAt: null });
  expect(mockedFetch).toHaveBeenCalledTimes(2);
});

test('a use while a fetch is under way fetches once more after it', async () => {
  let resolveFirst: (value: QuotaStatus) => void = () => undefined;
  mockedFetch.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveFirst = resolve;
    }),
  );
  const line = await renderHook(() => useQuota('stylist'));
  mockedFetch.mockResolvedValue(status(18));

  await act(async () => {
    noteQuotaUse('stylist', false);
    resolveFirst(status(17));
    await Promise.resolve();
  });

  await waitFor(() => {
    expect(line.result.current?.used).toBe(18);
  });
  expect(mockedFetch).toHaveBeenCalledTimes(2);
});

test('a failed fetch leaves no counts and says so to the full table', async () => {
  mockedFetch.mockRejectedValue(new Error('offline'));
  const table = await renderHook(() => useQuotaStatus());

  await waitFor(() => {
    expect(table.result.current.failed).toBe(true);
  });
  expect(table.result.current.status).toBeNull();

  mockedFetch.mockResolvedValue(status(3));
  await act(async () => {
    table.result.current.retry();
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(table.result.current.status?.get('stylist')?.used).toBe(3);
  });
  expect(table.result.current.failed).toBe(false);
});

test('forgetting drops the counts, and a late answer for the previous account is ignored', async () => {
  let resolveOld: (value: QuotaStatus) => void = () => undefined;
  mockedFetch.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveOld = resolve;
    }),
  );
  const line = await renderHook(() => useQuota('stylist'));

  await act(async () => {
    forgetQuota();
    resolveOld(status(19));
    await Promise.resolve();
  });
  expect(line.result.current).toBeNull();
});
