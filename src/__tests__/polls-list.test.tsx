// "Your polls": newest first with their state and votes, until the cleanup removes them; New poll and each row open.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import PollsScreen from '../app/polls';
import type { Poll } from '../polls/pollModel';
import { listPolls } from '../polls/pollRepository';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) }, useIsFocused: () => true }));
jest.mock('../polls/pollRepository', () => ({ listPolls: jest.fn() }));

const NOW = Date.now();
const at = (minutes: number): string => new Date(NOW + minutes * 60_000).toISOString();
const DAY = 24 * 60;
const poll = (id: string, overrides: Partial<Poll>): Poll => ({
  id,
  question: 'which_one',
  optionCount: 2,
  expiresAt: at(120),
  closedAt: null,
  createdAt: at(-60),
  counts: [1, 0],
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
});

test('each poll with its state and votes; one past its removal is left out', async () => {
  jest.mocked(listPolls).mockResolvedValue([
    poll('p-open', { question: 'tonight' }),
    poll('p-ended', { expiresAt: at(-DAY), createdAt: at(-2 * DAY), counts: [2, 2] }),
    poll('p-removed', { expiresAt: at(-8 * DAY), createdAt: at(-9 * DAY) }),
  ]);
  await render(<PollsScreen />);
  expect(await screen.findByText('Which one for tonight?')).toBeOnTheScreen();
  expect(screen.getByText(/^Open · (1 h 59 min|2 h) left · 1 vote$/)).toBeOnTheScreen();
  expect(screen.getByText('Ended · 4 votes')).toBeOnTheScreen();
  expect(screen.queryByTestId('poll-row-p-removed')).toBeNull();
  await fireEvent.press(screen.getByTestId('poll-row-p-ended'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/poll/[id]', params: { id: 'p-ended' } });
});

test('no polls yet: how to start, and New poll opens the create screen', async () => {
  jest.mocked(listPolls).mockResolvedValue([]);
  await render(<PollsScreen />);
  expect(await screen.findByText('No polls yet. Ask friends which saved outfit to wear.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'New poll' }));
  expect(router.push).toHaveBeenCalledWith('/new-poll');
});

test('a failed read offers a retry', async () => {
  jest.mocked(listPolls).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
  await render(<PollsScreen />);
  expect(await screen.findByText("Couldn't load your polls.")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('No polls yet. Ask friends which saved outfit to wear.')).toBeOnTheScreen();
});
