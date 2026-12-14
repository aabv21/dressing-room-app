// One poll: the counts and the time left, Share link only from the phone that made it, Close poll and Delete poll.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import PollScreen from '../app/poll/[id]';
import { kvRemove } from '../lib/kv';
import type { Poll } from '../polls/pollModel';
import { closePoll, deletePoll, getPoll, signPollImages } from '../polls/pollRepository';
import { pollLinksKey, readPollToken, storePollToken } from '../polls/pollStore';
import { sharePollLink } from '../polls/sharePollLink';

const POLL_ID = '50000000-0000-4000-8000-000000000001';
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ id: '50000000-0000-4000-8000-000000000001' }),
}));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../polls/pollRepository', () => ({ getPoll: jest.fn(), signPollImages: jest.fn(), closePoll: jest.fn(), deletePoll: jest.fn() }));
jest.mock('../polls/sharePollLink', () => ({ sharePollLink: jest.fn(() => Promise.resolve()) }));

const NOW = Date.now();
const at = (minutes: number): string => new Date(NOW + minutes * 60_000).toISOString();
const poll = (overrides: Partial<Poll> = {}): Poll => ({
  id: POLL_ID,
  question: 'which_one',
  optionCount: 2,
  expiresAt: at(5 * 60 + 20),
  closedAt: null,
  createdAt: at(-60),
  counts: [3, 5],
  ...overrides,
});

function lastAlertButtons(spy: jest.SpyInstance): AlertButton[] {
  const call = spy.mock.calls.at(-1) as [string, string, AlertButton[]] | undefined;
  if (call === undefined) throw new Error('no alert was shown');
  return call[2];
}

beforeEach(() => {
  jest.clearAllMocks();
  kvRemove(pollLinksKey('user-1'));
  storePollToken('user-1', POLL_ID, TOKEN);
  jest.mocked(getPoll).mockResolvedValue(poll());
  jest.mocked(signPollImages).mockResolvedValue(new Map([[1, 'https://x.test/1.webp']]));
  jest.mocked(closePoll).mockResolvedValue({ ok: true });
  jest.mocked(deletePoll).mockResolvedValue({ ok: true });
});

test('shows the question, the time left, the total and each option’s count and share, the leader marked', async () => {
  await render(<PollScreen />);
  expect(await screen.findByText('Which one should I wear?')).toBeOnTheScreen();
  expect(screen.getByText(/^Open · 5 h (19|20) min left · 8 votes$/)).toBeOnTheScreen();
  expect(within(screen.getByTestId('poll-option-1')).getByText('3 votes · 38%')).toBeOnTheScreen();
  expect(within(screen.getByTestId('poll-option-2')).getByText('5 votes · 63%')).toBeOnTheScreen();
  expect(within(screen.getByTestId('poll-option-2')).getByText('Most votes')).toBeOnTheScreen();
  await waitFor(() => {
    expect(within(screen.getByTestId('poll-option-2')).getByText('Image unavailable')).toBeOnTheScreen();
  });
});

test('shares the link from the phone that made the poll', async () => {
  await render(<PollScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Share link' }));
  expect(sharePollLink).toHaveBeenCalledWith(`Which one should I wear? Vote here: https://aabv21.github.io/dressing-room-app/poll/#${TOKEN}`);
});

test('on another phone, explains why there is no Share link', async () => {
  kvRemove(pollLinksKey('user-1'));
  await render(<PollScreen />);
  expect(await screen.findByText('The link can be shared again only from the phone that made the poll.')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Share link' })).toBeNull();
});

test('closes an open poll after a confirmation, then reads it again', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  await render(<PollScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Close poll' }));
  jest.mocked(getPoll).mockResolvedValue(poll({ closedAt: at(0) }));
  lastAlertButtons(alert)
    .find((button) => button.text === 'Close poll')
    ?.onPress?.();
  await waitFor(() => {
    expect(closePoll).toHaveBeenCalledWith(POLL_ID);
  });
  expect(await screen.findByText('Closed early · 8 votes')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Close poll' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Share link' })).toBeNull();
});

test('deletes the poll after a confirmation, forgets its link and leaves', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  await render(<PollScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Delete poll' }));
  lastAlertButtons(alert)
    .find((button) => button.text === 'Delete poll')
    ?.onPress?.();
  await waitFor(() => {
    expect(router.back).toHaveBeenCalled();
  });
  expect(deletePoll).toHaveBeenCalledWith('user-1', expect.objectContaining({ id: POLL_ID, optionCount: 2 }));
  expect(readPollToken('user-1', POLL_ID)).toBeNull();
});

test('a failed delete stays and says so', async () => {
  jest.mocked(deletePoll).mockResolvedValueOnce({ ok: false, error: 'network' });
  const alert = jest.spyOn(Alert, 'alert');
  await render(<PollScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Delete poll' }));
  lastAlertButtons(alert)
    .find((button) => button.text === 'Delete poll')
    ?.onPress?.();
  expect(await screen.findByText("Couldn't do that. Try again.")).toBeOnTheScreen();
  expect(router.back).not.toHaveBeenCalled();
});

test('an ended poll reads as ended, with no close', async () => {
  jest.mocked(getPoll).mockResolvedValue(poll({ expiresAt: at(-10), createdAt: at(-100) }));
  await render(<PollScreen />);
  expect(await screen.findByText('Ended · 8 votes')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Close poll' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Delete poll' })).toBeOnTheScreen();
});

test('a poll that is gone says so', async () => {
  jest.mocked(getPoll).mockResolvedValue(null);
  await render(<PollScreen />);
  expect(await screen.findByText('This poll was deleted.')).toBeOnTheScreen();
});
