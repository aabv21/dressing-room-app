// The challenge screen: the picker (kind, goal, window), the running, paused, completed and wrapped-up
// cards, and the writes, with the closet, the wear history and the repository mocked.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { randomUUID } from 'expo-crypto';
import { Alert, AppState, type AppStateStatus } from 'react-native';

import ChallengeScreen from '../app/challenge';
import type { Challenge } from '../challenges/challengeKinds';
import { endChallenge, fetchLatestChallenge, pauseChallenge, resumeChallenge, startChallenge } from '../challenges/challengeRepository';
import { challengeKey } from '../challenges/challengeStore';
import type { Garment } from '../closet/garmentRepository';
import { I18nProvider } from '../i18n/I18nProvider';
import { kvRemove, kvSet } from '../lib/kv';
import { localDate } from '../lib/localDate';
import { storedWearsKey } from '../stats/storedWears';
import { listWears, type WearWithItems } from '../stats/wearsRepository';
import { garment } from '../test/garmentFixture';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useIsFocused: jest.fn(() => true),
}));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => 'c-new') }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/outfitClientsMock.ts
jest.mock('../outfits/outfitRepository', () => require('../test/outfitClientsMock'));
// Today is Monday, Dec 14; a timestamp still reads as its own day.
jest.mock('../lib/localDate', () => {
  const actual = jest.requireActual<typeof import('../lib/localDate')>('../lib/localDate');
  return { localDate: jest.fn((now?: Date) => (now === undefined ? '2026-12-14' : actual.localDate(now))) };
});
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../stats/wearsRepository', () => ({ listWears: jest.fn() }));
jest.mock('../challenges/challengeRepository', () => ({
  fetchLatestChallenge: jest.fn(),
  startChallenge: jest.fn(),
  pauseChallenge: jest.fn(),
  resumeChallenge: jest.fn(),
  endChallenge: jest.fn(),
  completeChallenge: jest.fn(() => new Promise(() => undefined)),
}));

const mockCloset: { garments: Garment[] } = { garments: [] };
jest.mock('../closet/ClosetProvider', () => ({
  useCloset: () => ({ garments: mockCloset.garments, thumbUrls: new Map<string, string>(), status: 'ready' }),
}));

const mockedFetch = jest.mocked(fetchLatestChallenge);
const mockedStart = jest.mocked(startChallenge);
const mockedPause = jest.mocked(pauseChallenge);
const mockedResume = jest.mocked(resumeChallenge);
const mockedEnd = jest.mocked(endChallenge);

const done = { extraction_status: 'done' } as const;
const CLOSET: Garment[] = [
  garment({ ...done, id: 'tee', category: 't_shirt', colors: ['white'], created_at: '2026-01-10T12:00:00.000Z' }),
  garment({ ...done, id: 'jeans', category: 'jeans', colors: ['navy'], created_at: '2026-01-10T12:00:00.000Z' }),
  garment({ ...done, id: 'sneakers', category: 'sneakers', colors: ['white'], created_at: '2026-01-10T12:00:00.000Z' }),
];
const wear = (wornOn: string, garmentIds: string[]): WearWithItems => ({ id: `w-${wornOn}`, wornOn, occasion: null, score: null, garmentIds });

const RUNNING: Challenge = {
  id: 'c-1',
  kind: 'log_days',
  target: 5,
  startsOn: '2026-12-14',
  endsOn: '2026-12-20',
  pausedAt: null,
  completedAt: null,
  endedAt: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockCloset.garments = CLOSET;
  kvRemove(challengeKey('user-1'));
  kvRemove(storedWearsKey('user-1'));
  kvRemove('locale-preference');
  mockedFetch.mockResolvedValue(null);
  jest.mocked(listWears).mockResolvedValue([wear('2026-12-14', ['tee', 'jeans']), wear('2026-12-01', ['tee', 'jeans'])]);
  jest.mocked(randomUUID).mockReturnValue('c-new');
  jest.mocked(localDate).mockImplementation((now?: Date) => (now === undefined ? '2026-12-14' : jest.requireActual<typeof import('../lib/localDate')>('../lib/localDate').localDate(now)));
});

async function openPicker(): Promise<void> {
  await render(<ChallengeScreen />);
  await screen.findByLabelText('Pick a challenge');
}

describe('the picker', () => {
  test('lists the eight kinds under a calm intro, with nothing picked yet', async () => {
    await openPicker();

    expect(screen.getByRole('header', { name: 'Your challenge' })).toBeOnTheScreen();
    expect(screen.getByText(/Missing a day costs nothing/)).toBeOnTheScreen();
    const kinds = within(screen.getByLabelText('Pick a challenge')).getAllByRole('radio');
    expect(kinds).toHaveLength(8);
    expect(screen.getByRole('button', { name: 'Start challenge' })).toBeDisabled();
  });

  test('a kind the closet cannot make yet is disabled, with the reason', async () => {
    // Every piece was worn on Dec 1.
    jest.mocked(listWears).mockResolvedValue([wear('2026-12-01', ['tee', 'jeans', 'sneakers'])]);
    mockCloset.garments = CLOSET.map((g) => ({ ...g, last_worn_at: '2026-12-01T00:00:00.000Z' }));
    await openPicker();

    const shoes = screen.getByRole('radio', { name: /Every pair of shoes/ });
    expect(shoes).toBeDisabled();
    expect(within(shoes).getByText('Needs at least 2 pairs of shoes in your closet.')).toBeOnTheScreen();
    expect(within(screen.getByTestId('challenge-kind-rewear_forgotten')).getByText("Pieces count once they've been in your closet 3 months without a wear.")).toBeOnTheScreen();
    expect(within(screen.getByTestId('challenge-kind-let_go')).getByText("Pieces count once they've gone 6 months without a wear.")).toBeOnTheScreen();
  });

  test('the goal starts at the suggestion for the window and steps within its bounds', async () => {
    await openPicker();
    await fireEvent.press(screen.getByRole('radio', { name: /Outfit days/ }));

    const goal = screen.getByRole('adjustable', { name: 'Goal' });
    expect(goal).toHaveAccessibilityValue({ text: 'Log an outfit on 4 days' });
    await fireEvent.press(screen.getByRole('button', { name: 'Raise the goal' }));
    expect(goal).toHaveAccessibilityValue({ text: 'Log an outfit on 5 days' });
    await fireEvent(goal, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await fireEvent(goal, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await fireEvent(goal, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    // A week holds 7 days.
    expect(goal).toHaveAccessibilityValue({ text: 'Log an outfit on 7 days' });
    expect(screen.getByRole('button', { name: 'Raise the goal' })).toBeDisabled();
    await fireEvent(goal, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(goal).toHaveAccessibilityValue({ text: 'Log an outfit on 6 days' });
  });

  test('this week runs to Sunday, this month to its last day, and the suggestion follows', async () => {
    await openPicker();
    await fireEvent.press(screen.getByRole('radio', { name: /Outfit days/ }));

    expect(screen.getByRole('radio', { name: 'This week · until Sun, Dec 20' })).toBeSelected();
    await fireEvent.press(screen.getByRole('radio', { name: 'This month · until Thu, Dec 31' }));
    expect(screen.getByRole('adjustable', { name: 'Goal' })).toHaveAccessibilityValue({ text: 'Log an outfit on 9 days' });
  });

  test('Start sends the choice for this week from today, then shows the challenge', async () => {
    mockedStart.mockResolvedValue({ ok: true, challenge: { ...RUNNING, id: 'c-new', target: 4 } });
    await openPicker();
    await fireEvent.press(screen.getByRole('radio', { name: /Outfit days/ }));

    await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }));

    expect(mockedStart).toHaveBeenCalledWith({ id: 'c-new', kind: 'log_days', target: 4, startsOn: '2026-12-14', endsOn: '2026-12-20' }, null);
    expect(await screen.findByRole('progressbar', { name: 'Log an outfit on 4 days' })).toBeOnTheScreen();
  });

  test('a custom window picks its start and end, the end never before the start', async () => {
    mockedStart.mockResolvedValue({ ok: true, challenge: { ...RUNNING, id: 'c-new', startsOn: '2026-12-16', endsOn: '2026-12-22' } });
    await openPicker();
    await fireEvent.press(screen.getByRole('radio', { name: /No repeats/ }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Custom' }));

    await fireEvent.press(within(screen.getByLabelText('Starts')).getByRole('radio', { name: 'Wed, Dec 16' }));
    // The end strip starts on the start day and runs 92 days; an end still after the start stays.
    const ends = within(screen.getByLabelText('Ends')).getAllByRole('radio');
    expect(ends).toHaveLength(92);
    expect(ends[0]).toHaveProp('accessibilityLabel', 'Wed, Dec 16');
    expect(within(screen.getByLabelText('Ends')).getByRole('radio', { name: 'Sun, Dec 20' })).toBeSelected();
    await fireEvent.press(within(screen.getByLabelText('Ends')).getByRole('radio', { name: 'Tue, Dec 22' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }));

    expect(mockedStart).toHaveBeenCalledWith({ id: 'c-new', kind: 'distinct_outfits', target: 4, startsOn: '2026-12-16', endsOn: '2026-12-22' }, null);
  });

  test('a challenge another device started shows instead, with a note', async () => {
    mockedStart.mockResolvedValue({ ok: false, error: 'taken' });
    mockedFetch.mockResolvedValueOnce(null).mockResolvedValue({ ...RUNNING, id: 'c-other', kind: 'let_go', target: 3 });
    await openPicker();
    await fireEvent.press(screen.getByRole('radio', { name: /Let go/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }));

    expect(await screen.findByText('A challenge was just started on another device, so here it is.')).toBeOnTheScreen();
    expect(await screen.findByRole('progressbar', { name: "Sell or donate 3 pieces you haven't worn in 6 months" })).toBeOnTheScreen();
  });

  test('a retried start sends the same id, so the server can tell it from another device; a new pick gets a new one', async () => {
    jest.mocked(randomUUID).mockReturnValueOnce('c-first').mockReturnValueOnce('c-second');
    mockedStart.mockResolvedValueOnce({ ok: false, error: 'network' }).mockResolvedValueOnce({ ok: false, error: 'network' });
    mockedStart.mockResolvedValueOnce({ ok: true, challenge: { ...RUNNING, id: 'c-second' } });
    await openPicker();
    await fireEvent.press(screen.getByRole('radio', { name: /Outfit days/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }));
    await screen.findByText("Couldn't save. Check your internet and try again.");
    await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }));
    await waitFor(() => {
      expect(mockedStart).toHaveBeenCalledTimes(2);
    });
    expect(mockedStart.mock.calls.map(([input]) => input.id)).toEqual(['c-first', 'c-first']);

    await fireEvent.press(screen.getByRole('radio', { name: /No repeats/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }));
    await waitFor(() => {
      expect(mockedStart).toHaveBeenCalledTimes(3);
    });
    expect(mockedStart.mock.calls[2]?.[0].id).toBe('c-second');
  });

  test("past midnight, Start begins on the new day and a custom start is never yesterday", async () => {
    mockedStart.mockResolvedValue({ ok: true, challenge: { ...RUNNING, id: 'c-new' } });
    await openPicker();
    await fireEvent.press(screen.getByRole('radio', { name: /No repeats/ }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Custom' }));

    jest.mocked(localDate).mockImplementation((now?: Date) => (now === undefined ? '2026-12-15' : jest.requireActual<typeof import('../lib/localDate')>('../lib/localDate').localDate(now)));
    await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }));

    expect(mockedStart).toHaveBeenCalledWith(expect.objectContaining({ startsOn: '2026-12-15', endsOn: '2026-12-20' }), null);
  });

  test('back in the foreground on a new day, the screen reads the new day', async () => {
    const handlers: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      handlers.push(handler);
      return { remove: jest.fn() };
    });
    await openPicker();
    expect(jest.mocked(listWears)).toHaveBeenCalledWith('2025-12-14', '2026-12-14');

    jest.mocked(localDate).mockImplementation((now?: Date) => (now === undefined ? '2026-12-15' : jest.requireActual<typeof import('../lib/localDate')>('../lib/localDate').localDate(now)));
    await act(async () => {
      for (const handler of handlers) handler('active');
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(jest.mocked(listWears)).toHaveBeenCalledWith('2025-12-15', '2026-12-15');
    });
  });

  test('offline, Start says so and keeps the choice', async () => {
    mockedStart.mockResolvedValue({ ok: false, error: 'network' });
    await openPicker();
    await fireEvent.press(screen.getByRole('radio', { name: /Outfit days/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }));

    expect(await screen.findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: /Outfit days/ })).toBeSelected();
  });
});

describe('the challenge card', () => {
  test('running: the title, its progress for a screen reader, and the days left', async () => {
    mockedFetch.mockResolvedValue(RUNNING);
    await render(<ChallengeScreen />);

    const bar = await screen.findByRole('progressbar', { name: 'Log an outfit on 5 days' });
    expect(bar).toHaveAccessibilityValue({ min: 0, max: 5, now: 1, text: '1 of 5 days' });
    expect(screen.getByText('7 days left · until Sun, Dec 20')).toBeOnTheScreen();
    expect(screen.getByText('Outfit days')).toBeOnTheScreen();
  });

  test('Pause rests it; Resume moves the end by the days it rested', async () => {
    mockedFetch.mockResolvedValue(RUNNING);
    const paused: Challenge = { ...RUNNING, pausedAt: '2026-12-11T12:00:00.000Z' };
    mockedPause.mockResolvedValue({ ok: true, challenge: paused });
    mockedResume.mockResolvedValue({ ok: true, challenge: { ...RUNNING, endsOn: '2026-12-23' } });
    await render(<ChallengeScreen />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Pause' }));
    expect(mockedPause).toHaveBeenCalledWith('c-1', '2026-12-14');
    expect(await screen.findByText('Paused. The days it rests are added back when you resume.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Resume' }));
    // Paused on Dec 11, resumed on Dec 14: three days later.
    expect(mockedResume).toHaveBeenCalledWith('c-1', '2026-12-23', '2026-12-14');
    expect(await screen.findByText('10 days left · until Wed, Dec 23')).toBeOnTheScreen();
  });

  test('End asks first, and Keep going keeps it', async () => {
    mockedFetch.mockResolvedValue(RUNNING);
    mockedEnd.mockResolvedValue({ ok: true, challenge: { ...RUNNING, endedAt: '2026-12-14T15:00:00.000Z' } });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await render(<ChallengeScreen />);

    await fireEvent.press(await screen.findByRole('button', { name: 'End challenge' }));
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    expect(alert.mock.calls[0]?.[0]).toBe('End this challenge?');
    expect(alert.mock.calls[0]?.[1]).toBe('It ends here, and you can start another one any time.');
    expect(buttons.map((button) => button.text)).toEqual(['Keep going', 'End it']);
    expect(mockedEnd).not.toHaveBeenCalled();

    await act(async () => {
      buttons.find((button) => button.text === 'End it')?.onPress?.();
      await Promise.resolve();
    });
    expect(mockedEnd).toHaveBeenCalledWith('c-1');
    expect(await screen.findByText('Wrapped up: 1 of 5 days. Each step counted.')).toBeOnTheScreen();
  });

  test('completed: a calm note, then a new pick', async () => {
    mockedFetch.mockResolvedValue({ ...RUNNING, completedAt: '2026-12-14T12:00:00.000Z' });
    await render(<ChallengeScreen />);

    expect(await screen.findByText('You did it. Nicely done.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Pick a new challenge' }));
    expect(await screen.findByLabelText('Pick a challenge')).toBeOnTheScreen();
  });

  test('a challenge past its end wraps up quietly and a new one closes it', async () => {
    const lapsed: Challenge = { ...RUNNING, startsOn: '2026-12-01', endsOn: '2026-12-07' };
    mockedFetch.mockResolvedValue(lapsed);
    mockedStart.mockResolvedValue({ ok: true, challenge: { ...RUNNING, id: 'c-new' } });
    await render(<ChallengeScreen />);

    expect(await screen.findByText('Wrapped up: 1 of 5 days. Each step counted.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Pick a new challenge' }));
    await fireEvent.press(screen.getByRole('radio', { name: /Outfit days/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }));
    expect(mockedStart).toHaveBeenCalledWith(expect.objectContaining({ kind: 'log_days' }), 'c-1');
  });

  test('a lapsed challenge older than its summary goes straight to the picker, and the next start still closes it', async () => {
    const old: Challenge = { ...RUNNING, startsOn: '2026-11-10', endsOn: '2026-11-16' };
    mockedFetch.mockResolvedValue(old);
    mockedStart.mockResolvedValue({ ok: true, challenge: { ...RUNNING, id: 'c-new' } });
    await openPicker();

    await fireEvent.press(screen.getByRole('radio', { name: /Outfit days/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Start challenge' }));
    expect(mockedStart).toHaveBeenCalledWith(expect.objectContaining({ kind: 'log_days' }), 'c-1');
  });

  test("when the outfits can't load, the card says so and offers a retry, never a count of 0", async () => {
    mockedFetch.mockResolvedValue({ ...RUNNING, startsOn: '2026-12-01', endsOn: '2026-12-07' });
    jest.mocked(listWears).mockRejectedValueOnce(new Error('offline')).mockResolvedValue([wear('2026-12-02', ['tee'])]);
    await render(<ChallengeScreen />);

    expect(await screen.findByText("Couldn't load your outfits to count your progress.")).toBeOnTheScreen();
    expect(screen.getByText('This challenge has wrapped up.')).toBeOnTheScreen();
    expect(screen.queryByText(/0 of 5/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Wrapped up: 1 of 5 days. Each step counted.')).toBeOnTheScreen();
  });

  test('a failed read with nothing stored offers a retry', async () => {
    mockedFetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(RUNNING);
    await render(<ChallengeScreen />);

    expect(await screen.findByText("Couldn't load your challenge. Check your internet and try again.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.getByRole('progressbar', { name: 'Log an outfit on 5 days' })).toBeOnTheScreen();
    });
  });

  test('in Spanish', async () => {
    kvSet('locale-preference', 'es');
    mockedFetch.mockResolvedValue(RUNNING);
    await render(
      <I18nProvider>
        <ChallengeScreen />
      </I18nProvider>,
    );

    expect(await screen.findByRole('header', { name: 'Tu reto' })).toBeOnTheScreen();
    expect(screen.getByRole('progressbar', { name: 'Registra un outfit en 5 días' })).toHaveAccessibilityValue({ text: '1 de 5 días' });
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeOnTheScreen();
  });
});
