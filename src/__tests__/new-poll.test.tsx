// "Ask your friends": pick 2 to 4 saved outfits, a question and a length, then the images, the poll and the share.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';

import NewPollScreen from '../app/new-poll';
import type { Garment } from '../closet/garmentRepository';
import { kvRemove } from '../lib/kv';
import { listSavedOutfits, type SavedOutfit } from '../outfits/savedOutfits';
import { storedSavedKey } from '../outfits/storedSaved';
import { createPoll } from '../polls/createPoll';
import { capturePollImage } from '../polls/pollImage';
import { sharePollLink } from '../polls/sharePollLink';
import { garment } from '../test/garmentFixture';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/reanimatedMock.ts's module doc
jest.mock('react-native-reanimated', () => require('../test/reanimatedMock'));
jest.mock('expo-router', () => ({ router: { replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) } }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-12-14' }));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../outfits/savedOutfits', () => ({ listSavedOutfits: jest.fn() }));
jest.mock('../polls/createPoll', () => ({ createPoll: jest.fn() }));
jest.mock('../polls/pollImage', () => ({ capturePollImage: jest.fn() }));
jest.mock('../polls/sharePollLink', () => ({ sharePollLink: jest.fn(() => Promise.resolve()) }));

const done = { extraction_status: 'done', reviewed_at: '2026-09-01T12:00:00.000Z' } as const;
const id = (n: number): string => `00000000-0000-4000-8000-00000000000${String(n)}`;
const mockGarments: Garment[] = [1, 2, 3, 4, 5, 6].map((n) => garment({ ...done, id: id(n), category: n % 2 === 0 ? 'jeans' : 'blouse', colors: ['blue'] }));
jest.mock('../closet/ClosetProvider', () => ({ useCloset: () => ({ garments: mockGarments, thumbUrls: new Map<string, string>() }) }));

const outfit = (n: number, garmentIds: string[]): SavedOutfit => ({
  id: `o-${String(n)}`,
  savedAt: `2026-12-0${String(n)}T15:00:00Z`,
  score: null,
  garmentIds,
  name: `Look ${String(n)}`,
  occasion: null,
});
const SAVED = [outfit(1, [id(1), id(2)]), outfit(2, [id(3), id(4)]), outfit(3, [id(5), id(6)]), outfit(4, [id(1), id(4)]), outfit(5, [id(3), id(6)])];

beforeEach(() => {
  jest.clearAllMocks();
  kvRemove(storedSavedKey('user-1'));
  jest.mocked(listSavedOutfits).mockResolvedValue(SAVED);
  jest.mocked(randomUUID).mockReturnValue('50000000-0000-4000-8000-000000000001');
  jest.mocked(capturePollImage).mockResolvedValue(new Uint8Array([1]));
  jest.mocked(createPoll).mockResolvedValue({ ok: true, pollId: '50000000-0000-4000-8000-000000000001', token: 'AbCdEfGhIjKlMnOpQrStUv' });
});

const pick = async (n: number): Promise<void> => {
  await fireEvent.press(screen.getByRole('checkbox', { name: `Use Look ${String(n)} in the poll` }));
};

test('asks for 2 outfits before it can create the link', async () => {
  await render(<NewPollScreen />);
  await screen.findByText('Look 1');
  expect(screen.getByRole('button', { name: 'Pick at least 2 outfits' })).toBeDisabled();
  await pick(1);
  expect(screen.getByRole('button', { name: 'Pick at least 2 outfits' })).toBeDisabled();
  await pick(2);
  expect(screen.getByRole('button', { name: 'Create link' })).toBeEnabled();
  expect(screen.getByText('2 of 4 picked')).toBeOnTheScreen();
  expect(screen.getByText('Option 1')).toBeOnTheScreen();
  expect(screen.getByText('Option 2')).toBeOnTheScreen();
});

test('takes 4 outfits at most, and says so', async () => {
  await render(<NewPollScreen />);
  await screen.findByText('Look 1');
  for (const n of [1, 2, 3, 4, 5]) await pick(n);
  expect(screen.getByText('A poll takes 4 outfits at most.')).toBeOnTheScreen();
  expect(screen.getByText('4 of 4 picked')).toBeOnTheScreen();
  expect(screen.getByRole('checkbox', { name: 'Use Look 5 in the poll' })).not.toBeChecked();
});

test('captures each picked outfit in order, creates the poll with the question and the length, shares the link and opens the poll', async () => {
  await render(<NewPollScreen />);
  await screen.findByText('Look 1');
  await pick(2);
  await pick(1);
  await fireEvent.press(screen.getByRole('radio', { name: 'Which one for tonight?' }));
  await fireEvent.press(screen.getByRole('radio', { name: '72 h' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  await waitFor(() => {
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/poll/[id]', params: { id: '50000000-0000-4000-8000-000000000001' } });
  });
  expect(capturePollImage).toHaveBeenCalledTimes(2);
  expect(createPoll).toHaveBeenCalledWith({
    userId: 'user-1',
    pollId: '50000000-0000-4000-8000-000000000001',
    question: 'tonight',
    hours: 72,
    day: '2026-12-14',
    images: [new Uint8Array([1]), new Uint8Array([1])],
  });
  expect(sharePollLink).toHaveBeenCalledWith('Which one for tonight? Vote here: https://aabv21.github.io/dressing-room-app/poll/#AbCdEfGhIjKlMnOpQrStUv');
});

test.each([
  ['over_quota', "You've made today's 5 polls. Try again tomorrow."],
  ['network', 'No connection. Check your internet and try again.'],
  ['disabled', "Polls aren't available right now."],
] as const)('a %s refusal says why and stays', async (error, message) => {
  jest.mocked(createPoll).mockResolvedValueOnce({ ok: false, error });
  await render(<NewPollScreen />);
  await screen.findByText('Look 1');
  await pick(1);
  await pick(2);
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  expect(await screen.findByText(message)).toBeOnTheScreen();
  expect(router.replace).not.toHaveBeenCalled();
  expect(sharePollLink).not.toHaveBeenCalled();
});

test('a capture that fails publishes nothing', async () => {
  jest.mocked(capturePollImage).mockRejectedValueOnce(new Error('not laid out'));
  await render(<NewPollScreen />);
  await screen.findByText('Look 1');
  await pick(1);
  await pick(2);
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  expect(await screen.findByText("Couldn't make the outfit images. Try again.")).toBeOnTheScreen();
  expect(createPoll).not.toHaveBeenCalled();
});

test('with fewer than 2 saved outfits, says how to get there', async () => {
  jest.mocked(listSavedOutfits).mockResolvedValue([SAVED[0] ?? outfit(1, [])]);
  await render(<NewPollScreen />);
  expect(await screen.findByText('Save at least 2 outfits first: rate an outfit, then save it.')).toBeOnTheScreen();
});
