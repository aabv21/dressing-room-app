// "Ask your friends": pick 2 to 4 saved outfits, a question and a length, preview the cards friends get, then the
// images, the poll and the share; a retry after an unclear answer, a double tap, leaving mid-create, polls left today.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';

import NewPollScreen from '../app/new-poll';
import type { Garment } from '../closet/garmentRepository';
import { kvRemove } from '../lib/kv';
import { listSavedOutfits, type SavedOutfit } from '../outfits/savedOutfits';
import { storedSavedKey } from '../outfits/storedSaved';
import { createPoll, type CreatePollResult } from '../polls/createPoll';
import { capturePollImage } from '../polls/pollImage';
import { sharePollLink } from '../polls/sharePollLink';
import { fetchQuotaStatus } from '../quota/quotaClient';
import { forgetQuota } from '../quota/quotaStore';
import { garment } from '../test/garmentFixture';
import { quotaStatus } from '../test/quotaFixture';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/reanimatedMock.ts's module doc
jest.mock('react-native-reanimated', () => require('../test/reanimatedMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quota/quotaClient', () => require('../test/quotaClientMock'));
// Records whether the screen blocks leaving (the back gesture, hardware back) and what it does if tried.
const mockPrevent = { active: false, onAttempt: undefined as (() => void) | undefined };
jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  useIsFocused: () => true,
  usePreventRemove: (prevent: boolean, callback: () => void) => {
    mockPrevent.active = prevent;
    mockPrevent.onAttempt = prevent ? callback : undefined;
  },
}));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-12-14' }));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../outfits/savedOutfits', () => ({ listSavedOutfits: jest.fn() }));
jest.mock('../polls/createPoll', () => ({ createPoll: jest.fn() }));
jest.mock('../polls/pollImage', () => ({ capturePollImage: jest.fn() }));
jest.mock('../polls/sharePollLink', () => ({ sharePollLink: jest.fn(() => Promise.resolve()) }));
jest.mock('../ui/a11y', () => ({ announceForAccessibility: jest.fn() }));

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
const POLL_A = '50000000-0000-4000-8000-00000000000a';
const POLL_B = '50000000-0000-4000-8000-00000000000b';
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv';

/** Each card's capture answers bytes naming its outfit, so the images' order shows the pick order. */
const bytesOf = (outfitId: string): Uint8Array<ArrayBuffer> => new Uint8Array([Number(outfitId.slice(2))]);
type Target = { props?: { testID?: string } } | null;

beforeEach(() => {
  jest.clearAllMocks();
  forgetQuota();
  kvRemove(storedSavedKey('user-1'));
  mockPrevent.active = false;
  mockPrevent.onAttempt = undefined;
  // Reset, not just cleared: a queued `…Once` a test didn't use would leak into the next.
  jest.mocked(listSavedOutfits).mockReset().mockResolvedValue(SAVED);
  jest.mocked(randomUUID).mockReset().mockReturnValueOnce(POLL_A).mockReturnValue(POLL_B);
  jest
    .mocked(capturePollImage)
    .mockReset()
    .mockImplementation((target) => Promise.resolve(bytesOf(((target as Target)?.props?.testID ?? 'card-o-0').replace('poll-card-', ''))));
  jest.mocked(createPoll).mockReset().mockResolvedValue({ ok: true, pollId: POLL_A, token: TOKEN });
  jest.mocked(fetchQuotaStatus).mockResolvedValue(quotaStatus({ poll: { used: 2, limit: 5, resetsAt: null } }));
});

const pick = async (n: number): Promise<void> => {
  await fireEvent.press(screen.getByRole('checkbox', { name: `Use Look ${String(n)} in the poll` }));
};

async function toPreview(...looks: number[]): Promise<void> {
  await render(<NewPollScreen />);
  await screen.findByText('Look 1');
  for (const n of looks) await pick(n);
  await fireEvent.press(screen.getByRole('button', { name: 'Preview' }));
}

test('asks for 2 outfits before it can preview them, and says how many polls are left today', async () => {
  await render(<NewPollScreen />);
  await screen.findByText('Look 1');
  expect(await screen.findByText('3 of 5 left today')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Pick at least 2 outfits' })).toBeDisabled();
  await pick(1);
  expect(screen.getByRole('button', { name: 'Pick at least 2 outfits' })).toBeDisabled();
  await pick(2);
  expect(screen.getByRole('button', { name: 'Preview' })).toBeEnabled();
  expect(screen.getByText('2 of 4 picked')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Create link' })).toBeNull();
});

test('takes 4 outfits at most, and says so', async () => {
  await render(<NewPollScreen />);
  await screen.findByText('Look 1');
  for (const n of [1, 2, 3, 4, 5]) await pick(n);
  expect(screen.getByText('A poll takes 4 outfits at most.')).toBeOnTheScreen();
  expect(screen.getByText('4 of 4 picked')).toBeOnTheScreen();
  expect(screen.getByRole('checkbox', { name: 'Use Look 5 in the poll' })).not.toBeChecked();
});

test('the lengths are spoken in full', async () => {
  await render(<NewPollScreen />);
  await screen.findByText('Look 1');
  expect(screen.getByRole('radio', { name: '72 hours' })).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: '3 hours' })).toBeOnTheScreen();
});

test('the preview shows every card friends will get, says to check them, and goes back to the picks', async () => {
  await toPreview(2, 1);
  expect(screen.getByText("Friends see exactly these cards, with each piece's photo as you saved it. Check them before you share.")).toBeOnTheScreen();
  expect(screen.getByText('Option 1')).toBeOnTheScreen();
  expect(screen.getByText('Option 2')).toBeOnTheScreen();
  expect(screen.getByTestId('poll-card-o-2')).toBeOnTheScreen();
  expect(screen.getByTestId('poll-card-o-1')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to the outfits' }));
  expect(screen.getByText('2 of 4 picked')).toBeOnTheScreen();
});

test('hardware back on the preview returns to the picks instead of leaving', async () => {
  await toPreview(1, 2);
  expect(mockPrevent.active).toBe(true);
  await act(async () => {
    mockPrevent.onAttempt?.();
    await Promise.resolve();
  });
  expect(await screen.findByText('2 of 4 picked')).toBeOnTheScreen();
  expect(router.back).not.toHaveBeenCalled();
});

test('captures each picked outfit in pick order, creates the poll with the question and the length, shares the link and opens the poll', async () => {
  await render(<NewPollScreen />);
  await screen.findByText('Look 1');
  await pick(3);
  await pick(1);
  await fireEvent.press(screen.getByRole('radio', { name: 'Which one for tonight?' }));
  await fireEvent.press(screen.getByRole('radio', { name: '72 hours' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Preview' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  await waitFor(() => {
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/poll/[id]', params: { id: POLL_A } });
  });
  expect(createPoll).toHaveBeenCalledWith({
    userId: 'user-1',
    pollId: POLL_A,
    question: 'tonight',
    hours: 72,
    day: '2026-12-14',
    images: [bytesOf('o-3'), bytesOf('o-1')],
    retry: false,
  });
  expect(sharePollLink).toHaveBeenCalledWith(`Which one for tonight? Vote here: https://aabv21.github.io/dressing-room-app/poll/#${TOKEN}`);
});

test('a double tap on Create link creates one poll', async () => {
  let finish: (result: CreatePollResult) => void = () => undefined;
  jest.mocked(createPoll).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  await toPreview(1, 2);
  const create = screen.getByRole('button', { name: 'Create link' });
  await fireEvent.press(create);
  await fireEvent.press(create);
  await act(async () => {
    finish({ ok: true, pollId: POLL_A, token: TOKEN });
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(router.replace).toHaveBeenCalledTimes(1);
  });
  expect(createPoll).toHaveBeenCalledTimes(1);
});

test.each([
  ['over_quota', "You've made today's 5 polls. Try again tomorrow."],
  ['disabled', "Polls aren't available right now."],
  ['upload_refused', "The outfit images couldn't be uploaded. Try again later."],
] as const)('a definite refusal (%s) says why, stays, and a retry starts a new poll', async (error, message) => {
  jest.mocked(createPoll).mockResolvedValueOnce({ ok: false, error, unclear: false });
  await toPreview(1, 2);
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  expect(await screen.findByText(message)).toBeOnTheScreen();
  expect(router.replace).not.toHaveBeenCalled();
  expect(sharePollLink).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  await waitFor(() => {
    expect(createPoll).toHaveBeenCalledTimes(2);
  });
  expect(jest.mocked(createPoll).mock.calls[1]?.[0]).toMatchObject({ pollId: POLL_B, retry: false });
});

test.each([
  ['network', 'No connection. Check your internet and try again.'],
  ['server', "Couldn't create the poll. Try again."],
] as const)('after an unclear answer (%s) a retry keeps the same poll id', async (error, message) => {
  jest.mocked(createPoll).mockResolvedValueOnce({ ok: false, error, unclear: true });
  await toPreview(1, 2);
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  expect(await screen.findByText(message)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  await waitFor(() => {
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/poll/[id]', params: { id: POLL_A } });
  });
  expect(jest.mocked(createPoll).mock.calls.map((call) => [call[0].pollId, call[0].retry])).toEqual([
    [POLL_A, false],
    [POLL_A, true],
  ]);
});

test('a retry that finds the poll the first try made opens it without sharing a link it no longer has', async () => {
  jest.mocked(createPoll).mockResolvedValueOnce({ ok: false, error: 'network', unclear: true }).mockResolvedValueOnce({ ok: true, pollId: POLL_A, token: null });
  await toPreview(1, 2);
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  await screen.findByText('No connection. Check your internet and try again.');
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  await waitFor(() => {
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/poll/[id]', params: { id: POLL_A } });
  });
  expect(sharePollLink).not.toHaveBeenCalled();
});

test('a capture that fails publishes nothing', async () => {
  jest.mocked(capturePollImage).mockRejectedValueOnce(new Error('not laid out'));
  await toPreview(1, 2);
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  expect(await screen.findByText("Couldn't make the outfit images. Try again.")).toBeOnTheScreen();
  expect(createPoll).not.toHaveBeenCalled();
});

test('while the link is being made, leaving is held back with a word, and the screen stays', async () => {
  let finish: (result: CreatePollResult) => void = () => undefined;
  jest.mocked(createPoll).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  await toPreview(1, 2);
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  expect(mockPrevent.active).toBe(true);
  const { announceForAccessibility } = jest.requireMock<{ announceForAccessibility: jest.Mock }>('../ui/a11y');
  await act(async () => {
    mockPrevent.onAttempt?.();
    await Promise.resolve();
  });
  expect(announceForAccessibility).toHaveBeenCalledWith('Creating the link. Wait a moment.');
  expect(screen.getByRole('button', { name: 'Creating link…' })).toBeOnTheScreen();
  await act(async () => {
    finish({ ok: true, pollId: POLL_A, token: TOKEN });
    await Promise.resolve();
  });
});

test('a screen that is gone when the poll comes back neither shares nor navigates', async () => {
  let finish: (result: CreatePollResult) => void = () => undefined;
  jest.mocked(createPoll).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  await toPreview(1, 2);
  await fireEvent.press(screen.getByRole('button', { name: 'Create link' }));
  await waitFor(() => {
    expect(createPoll).toHaveBeenCalledTimes(1);
  });
  await screen.unmount();
  await act(async () => {
    finish({ ok: true, pollId: POLL_A, token: TOKEN });
    await Promise.resolve();
  });
  expect(sharePollLink).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
});

test('with fewer than 2 usable saved outfits, says how to get there', async () => {
  // The second outfit's pieces have all left the closet, so it can't be a poll's option.
  jest.mocked(listSavedOutfits).mockResolvedValue([SAVED[0] ?? outfit(1, []), outfit(9, ['gone-1', 'gone-2'])]);
  await render(<NewPollScreen />);
  expect(await screen.findByText('Save at least 2 outfits first: rate an outfit, then save it.')).toBeOnTheScreen();
});
