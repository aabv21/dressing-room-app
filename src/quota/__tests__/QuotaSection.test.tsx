// Profile's "Daily AI uses": every kind in a fixed order, when they reset, loading and failure.
import { fireEvent, render, screen } from '@testing-library/react-native';

import { fetchQuotaStatus } from '../quotaClient';
import { formatResetTime } from '../quotaRules';
import { QuotaSection } from '../QuotaSection';
import { forgetQuota } from '../quotaStore';
import { quotaStatus } from '../../test/quotaFixture';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quotaClient', () => require('../../test/quotaClientMock'));
jest.mock('../../lib/localDate', () => ({ localDate: () => '2026-12-11' }));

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
});

beforeEach(() => {
  forgetQuota();
  mockedFetch.mockReset();
});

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
