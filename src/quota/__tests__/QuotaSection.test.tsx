// Profile's "Daily uses": every kind in a fixed order, when they reset, loading and failure.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { fetchQuotaStatus } from '../quotaClient';
import { formatResetTime } from '../quotaRules';
import { QuotaSection } from '../QuotaSection';
import { forgetQuota } from '../quotaStore';
import { quotaStatus } from '../../test/quotaFixture';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quotaClient', () => require('../../test/quotaClientMock'));
const mockDay = { value: '2026-12-11' };
jest.mock('../../lib/localDate', () => ({ localDate: () => mockDay.value }));
const mockFocus = { focused: true };
jest.mock('expo-router', () => ({ useIsFocused: () => mockFocus.focused }));
const mockLocales = { tags: ['en-US'] };
jest.mock('expo-localization', () => ({
  getLocales: () => mockLocales.tags.map((languageTag) => ({ languageTag, languageCode: languageTag.slice(0, 2) })),
}));

const mockedFetch = jest.mocked(fetchQuotaStatus);
const UTC_MIDNIGHT = '2026-12-12T00:00:00+00:00';

const FULL = quotaStatus({
  extraction: { used: 4, limit: 100, resetsAt: UTC_MIDNIGHT },
  stylist: { used: 20, limit: 20, resetsAt: null },
  lucky: { used: 3, limit: 10, resetsAt: null },
  rating: { used: 0, limit: 50, resetsAt: null },
  buy_check: { used: 1, limit: 5, resetsAt: null },
  trip: { used: 0, limit: 5, resetsAt: null },
  for_you: { used: 1, limit: 1, resetsAt: null },
  link_import: { used: 2, limit: 20, resetsAt: null },
  detection: { used: 3, limit: 10, resetsAt: null },
  poll: { used: 1, limit: 5, resetsAt: null },
});

let now = 1_000_000;
let appStateListeners: ((state: AppStateStatus) => void)[] = [];

beforeEach(() => {
  forgetQuota();
  mockedFetch.mockReset();
  mockDay.value = '2026-12-11';
  mockFocus.focused = true;
  mockLocales.tags = ['en-US'];
  now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  appStateListeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListeners.push(listener);
    return { remove: jest.fn() };
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

const ONE_ROW = quotaStatus({ lucky: { used: 3, limit: 10, resetsAt: null } });

test('one row per kind in a fixed order, with what is left', async () => {
  mockedFetch.mockResolvedValue(FULL);
  await render(<QuotaSection />);

  await screen.findByLabelText('Outfit suggestions, 7 of 10 left');
  const labels = screen.getAllByTestId('quota-row').map((row) => row.props.accessibilityLabel as string);
  expect(labels).toEqual([
    'Outfit suggestions, 7 of 10 left',
    'AI ratings, 50 of 50 left',
    'Stylist messages, 0 of 20 left',
    'Purchase checks, 4 of 5 left',
    'Trip plans, 5 of 5 left',
    'New For you ideas, 0 of 1 left',
    'Photo readings, 96 of 100 left',
    'Photo scans, 7 of 10 left',
    'Store links, 18 of 20 left',
    'Polls, 4 of 5 left',
  ]);
  expect(screen.getByText('They reset at midnight.')).toBeTruthy();
  expect(screen.getByText(`Photo readings reset at ${formatResetTime(UTC_MIDNIGHT, 'en')}.`)).toBeTruthy();
});

test('says it is checking while the read is under way', async () => {
  mockedFetch.mockReturnValue(new Promise(() => undefined));
  await render(<QuotaSection />);
  expect(screen.getByText("Checking today's uses…")).toBeTruthy();
});

test('a failed read says so and tries again on request', async () => {
  mockedFetch.mockRejectedValueOnce(new Error('offline'));
  await render(<QuotaSection />);

  expect(await screen.findByText("Couldn't load today's uses.")).toBeTruthy();
  mockedFetch.mockResolvedValue(FULL);
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByLabelText('Outfit suggestions, 7 of 10 left')).toBeTruthy();
  expect(mockedFetch).toHaveBeenCalledTimes(2);
});

describe('staying fresh in a tab that stays mounted', () => {
  test('a refocus after midnight reads the new day', async () => {
    mockedFetch.mockResolvedValue(ONE_ROW);
    const view = await render(<QuotaSection />);
    await screen.findByLabelText('Outfit suggestions, 7 of 10 left');

    mockFocus.focused = false;
    await view.rerender(<QuotaSection />);
    mockDay.value = '2026-12-12';
    mockFocus.focused = true;
    await view.rerender(<QuotaSection />);

    expect(mockedFetch).toHaveBeenLastCalledWith('2026-12-12');
    expect(await screen.findByLabelText('Outfit suggestions, 7 of 10 left')).toBeOnTheScreen();
  });

  test('a refocus within a minute reuses the answer; after it, reads again', async () => {
    mockedFetch.mockResolvedValue(ONE_ROW);
    const view = await render(<QuotaSection />);
    await screen.findByLabelText('Outfit suggestions, 7 of 10 left');

    const refocus = async (): Promise<void> => {
      mockFocus.focused = false;
      await view.rerender(<QuotaSection />);
      mockFocus.focused = true;
      await view.rerender(<QuotaSection />);
    };
    now += 30_000;
    await refocus();
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    now += 31_000;
    await refocus();
    expect(mockedFetch).toHaveBeenCalledTimes(2);
  });

  test('coming back to the foreground after the minute reads again', async () => {
    mockedFetch.mockResolvedValue(ONE_ROW);
    await render(<QuotaSection />);
    await screen.findByLabelText('Outfit suggestions, 7 of 10 left');

    now += 61_000;
    await act(async () => {
      for (const listener of appStateListeners) listener('active');
      await Promise.resolve();
    });
    expect(mockedFetch).toHaveBeenCalledTimes(2);
  });
});

test('counters the server moved to the UTC day say the time they reset', async () => {
  mockedFetch.mockResolvedValue(quotaStatus({ lucky: { used: 3, limit: 10, resetsAt: UTC_MIDNIGHT } }));
  await render(<QuotaSection />);

  expect(await screen.findByText(`They reset at ${formatResetTime(UTC_MIDNIGHT, 'en')}.`)).toBeOnTheScreen();
  expect(screen.queryByText('They reset at midnight.')).toBeNull();
});

test('in Spanish one left reads in the singular', async () => {
  mockLocales.tags = ['es-CO'];
  mockedFetch.mockResolvedValue(quotaStatus({ trip: { used: 4, limit: 5, resetsAt: null }, lucky: { used: 7, limit: 10, resetsAt: null } }));
  await render(<QuotaSection />);

  expect(await screen.findByText('Queda 1 de 5')).toBeOnTheScreen();
  expect(screen.getByText('Quedan 3 de 10')).toBeOnTheScreen();
});
