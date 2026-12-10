// The entry points' line: hidden until few are left, "None left today" at 0, the kind in its label.
import { act, render, screen } from '@testing-library/react-native';

import { fetchQuotaStatus } from '../quotaClient';
import { formatResetTime, type QuotaCount, type QuotaKind } from '../quotaRules';
import { QuotaLine } from '../QuotaLine';
import { forgetQuota } from '../quotaStore';
import { quotaStatus } from '../../test/quotaFixture';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quotaClient', () => require('../../test/quotaClientMock'));
jest.mock('../../lib/localDate', () => ({ localDate: () => '2026-12-11' }));
jest.mock('expo-router', () => ({ useIsFocused: () => true }));

const mockedFetch = jest.mocked(fetchQuotaStatus);

function answer(counts: Partial<Record<QuotaKind, QuotaCount>>): void {
  mockedFetch.mockResolvedValue(quotaStatus(counts));
}

/** Lets the background fetch settle, for a test that expects nothing to show. */
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  forgetQuota();
  mockedFetch.mockReset();
});

test('nothing while plenty are left', async () => {
  answer({ lucky: { used: 6, limit: 10, resetsAt: null } });
  await render(<QuotaLine kind="lucky" />);
  await settle();
  expect(mockedFetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/left today/)).toBeNull();
});

test('the count once 3 or fewer are left, with the kind in its label', async () => {
  answer({ stylist: { used: 17, limit: 20, resetsAt: null } });
  await render(<QuotaLine kind="stylist" />);

  const line = await screen.findByText('3 of 20 left today');
  expect(line.props.accessibilityLabel).toBe('Stylist messages: 3 of 20 left today');
});

test('one left reads in the singular', async () => {
  answer({ trip: { used: 4, limit: 5, resetsAt: null } });
  await render(<QuotaLine kind="trip" />);
  expect(await screen.findByText('1 of 5 left today')).toBeTruthy();
});

test('none left says when they come back', async () => {
  answer({ rating: { used: 50, limit: 50, resetsAt: null } });
  await render(<QuotaLine kind="rating" />);
  expect(await screen.findByText('None left today. Resets at midnight.')).toBeTruthy();
});

test('a limit lowered under the count reads as none left', async () => {
  answer({ buy_check: { used: 5, limit: 3 + 1, resetsAt: null } });
  await render(<QuotaLine kind="buy_check" />);
  expect(await screen.findByText('None left today. Resets at midnight.')).toBeTruthy();
});

test('a 1-a-day kind never shows it', async () => {
  answer({ for_you: { used: 1, limit: 1, resetsAt: null } });
  await render(<QuotaLine kind="for_you" />);
  await settle();
  expect(mockedFetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/left today/)).toBeNull();
});

test('none left on a counter the server moved to the UTC day says the time it resets', async () => {
  answer({ stylist: { used: 20, limit: 20, resetsAt: '2026-12-12T00:00:00+00:00' } });
  await render(<QuotaLine kind="stylist" />);
  const time = formatResetTime('2026-12-12T00:00:00+00:00', 'en');
  expect(await screen.findByText(`None left today. Resets at ${time}.`)).toBeOnTheScreen();
});
