import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import type { Garment } from '../../closet/garmentRepository';
import { allowUserKeys, kvKeys, kvRemove } from '../../lib/kv';
import { UNDO_WINDOW_MS } from '../../outfits/undoWindow';
import type { WearWithItems } from '../../stats/wearsRepository';
import { garment } from '../../test/garmentFixture';
import { completeChallenge, fetchLatestChallenge, pauseChallenge, resumeChallenge, startChallenge } from '../challengeRepository';
import type { Challenge } from '../challengeKinds';
import { storeChallenge, useStoredChallenge } from '../challengeStore';
import { useChallenge, useChallengeStatus } from '../useChallenge';

jest.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../challengeRepository', () => ({
  fetchLatestChallenge: jest.fn(),
  startChallenge: jest.fn(),
  pauseChallenge: jest.fn(),
  resumeChallenge: jest.fn(),
  endChallenge: jest.fn(),
  completeChallenge: jest.fn(),
}));

const USER = 'user-1';
const mockedFetch = jest.mocked(fetchLatestChallenge);
const mockedStart = jest.mocked(startChallenge);
const mockedPause = jest.mocked(pauseChallenge);
const mockedResume = jest.mocked(resumeChallenge);
const mockedComplete = jest.mocked(completeChallenge);

const RUNNING: Challenge = {
  id: 'c-1',
  kind: 'log_days',
  target: 2,
  startsOn: '2026-12-14',
  endsOn: '2026-12-20',
  pausedAt: null,
  completedAt: null,
  endedAt: null,
};

const wear = (wornOn: string): WearWithItems => ({ id: `w-${wornOn}`, wornOn, occasion: null, score: null, garmentIds: ['g-1'] });

beforeEach(() => {
  for (const key of kvKeys()) kvRemove(key);
  allowUserKeys(USER);
  jest.clearAllMocks();
});

describe('useChallenge', () => {
  test('a read stores the challenge and every reader shows it', async () => {
    mockedFetch.mockResolvedValueOnce(RUNNING);

    const { result } = await renderHook(() => useChallenge({ enabled: true }));
    const other = await renderHook(() => useChallenge({ enabled: false }));

    await waitFor(() => {
      expect(result.current.challenge).toEqual(RUNNING);
    });
    expect(result.current).toMatchObject({ loaded: true, failed: false, offline: false });
    expect(other.result.current.challenge).toEqual(RUNNING);
    expect(mockedFetch).toHaveBeenCalledTimes(1);
  });

  test('a failed read shows the stored copy as offline, or fails with nothing stored', async () => {
    mockedFetch.mockRejectedValueOnce(new Error('offline'));
    const empty = await renderHook(() => useChallenge({ enabled: true }));
    await waitFor(() => {
      expect(empty.result.current.failed).toBe(true);
    });
    expect(empty.result.current).toMatchObject({ challenge: null, loaded: false });

    storeChallenge(USER, RUNNING);
    mockedFetch.mockRejectedValueOnce(new Error('offline'));
    const stored = await renderHook(() => useChallenge({ enabled: true }));
    await waitFor(() => {
      expect(stored.result.current.offline).toBe(true);
    });
    expect(stored.result.current).toMatchObject({ challenge: RUNNING, loaded: true, failed: false });
  });

  test("start sends the screen's id and closes a lapsed challenge first", async () => {
    const lapsed: Challenge = { ...RUNNING, id: 'c-old', startsOn: '2026-12-01', endsOn: '2026-12-07' };
    storeChallenge(USER, lapsed);
    mockedFetch.mockResolvedValueOnce(lapsed);
    const started: Challenge = { ...RUNNING, id: 'c-new' };
    mockedStart.mockResolvedValueOnce({ ok: true, challenge: started });

    const { result } = await renderHook(() => useChallenge({ enabled: true }));
    await waitFor(() => {
      expect(mockedFetch).toHaveBeenCalled();
    });
    let outcome: Awaited<ReturnType<typeof result.current.start>> | undefined;
    await act(async () => {
      outcome = await result.current.start({ id: 'c-new', kind: 'log_days', target: 2, startsOn: '2026-12-14', endsOn: '2026-12-20' }, '2026-12-14');
    });

    expect(mockedStart).toHaveBeenCalledWith({ id: 'c-new', kind: 'log_days', target: 2, startsOn: '2026-12-14', endsOn: '2026-12-20' }, 'c-old');
    expect(outcome).toEqual({ ok: true, challenge: started });
    expect(result.current.challenge).toEqual(started);
  });

  test('a start another phone beat reloads to show its challenge', async () => {
    mockedFetch.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...RUNNING, id: 'c-other' });
    mockedStart.mockResolvedValueOnce({ ok: false, error: 'taken' });

    const { result } = await renderHook(() => useChallenge({ enabled: true }));
    await waitFor(() => {
      expect(result.current.loaded).toBe(true);
    });
    await act(async () => {
      await result.current.start({ id: 'c-new', kind: 'log_days', target: 2, startsOn: '2026-12-14', endsOn: '2026-12-20' }, '2026-12-14');
    });

    expect(mockedStart).toHaveBeenCalledWith(expect.objectContaining({ id: 'c-new' }), null);
    await waitFor(() => {
      expect(result.current.challenge?.id).toBe('c-other');
    });
  });

  test('pause and resume write the shown challenge and store the answer; resume moves the end', async () => {
    const paused: Challenge = { ...RUNNING, pausedAt: '2026-12-16T12:00:00.000Z' };
    mockedFetch.mockResolvedValueOnce(RUNNING);
    mockedPause.mockResolvedValueOnce({ ok: true, challenge: paused });
    mockedResume.mockResolvedValueOnce({ ok: true, challenge: { ...RUNNING, endsOn: '2026-12-23' } });

    const { result } = await renderHook(() => useChallenge({ enabled: true }));
    await waitFor(() => {
      expect(result.current.challenge).toEqual(RUNNING);
    });
    await act(async () => {
      await result.current.pause('2026-12-16');
    });
    expect(mockedPause).toHaveBeenCalledWith('c-1', '2026-12-16');
    expect(result.current.challenge).toEqual(paused);

    await act(async () => {
      await result.current.resume('2026-12-19');
    });
    expect(mockedResume).toHaveBeenCalledWith('c-1', '2026-12-23', '2026-12-19');
    expect(result.current.challenge?.endsOn).toBe('2026-12-23');
  });

  test('a read that began before a write never overwrites it', async () => {
    const paused: Challenge = { ...RUNNING, pausedAt: '2026-12-16T12:00:00.000Z' };
    storeChallenge(USER, RUNNING);
    let answer: (value: Challenge | null) => void = () => undefined;
    mockedFetch.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    mockedPause.mockResolvedValueOnce({ ok: true, challenge: paused });

    const { result } = await renderHook(() => useChallenge({ enabled: true }));
    await act(async () => {
      await result.current.pause('2026-12-16');
    });
    expect(result.current.challenge).toEqual(paused);

    await act(async () => {
      answer(RUNNING);
      await Promise.resolve();
    });
    expect(result.current.challenge).toEqual(paused);
  });
});

describe('useChallengeStatus', () => {
  test('records the completion once when a running challenge reaches its target, and announces it', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    storeChallenge(USER, RUNNING);
    let finish: (value: Awaited<ReturnType<typeof completeChallenge>>) => void = () => undefined;
    mockedComplete.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const garments = [garment({ id: 'g-1' })];
    const wears = [wear('2026-12-14'), wear('2026-12-15')];
    // Stats and the challenge screen both read the stored challenge.
    const useBoth = ({ list }: { list: WearWithItems[] }) => useChallengeStatus(useStoredChallenge(USER)?.challenge ?? null, garments, list, '2026-12-16');

    const stats = await renderHook(useBoth, { initialProps: { list: wears } });
    await stats.rerender({ list: [...wears] });
    const screen = await renderHook(useBoth, { initialProps: { list: wears } });
    expect(stats.result.current).toMatchObject({ state: 'running', done: 2 });

    await act(async () => {
      finish({ ok: true, challenge: { ...RUNNING, completedAt: '2026-12-16T12:00:00.000Z' } });
      await Promise.resolve();
    });

    expect(mockedComplete).toHaveBeenCalledTimes(1);
    expect(mockedComplete).toHaveBeenCalledWith('c-1');
    expect(stats.result.current.state).toBe('completed');
    expect(screen.result.current.state).toBe('completed');
    expect(announce).toHaveBeenCalledWith('Challenge complete. Nicely done.');
  });

  test('a challenge past its end that reached its goal inside its window is recorded as completed', async () => {
    const lapsed: Challenge = { ...RUNNING, startsOn: '2026-12-01', endsOn: '2026-12-07' };
    storeChallenge(USER, lapsed);
    mockedComplete.mockResolvedValue({ ok: true, challenge: { ...lapsed, completedAt: '2026-12-16T12:00:00.000Z' } });
    const garments = [garment({ id: 'g-1' })];
    // Two days inside the window; the wear after its end doesn't count.
    const wears = [wear('2026-12-06'), wear('2026-12-07'), wear('2026-12-10')];

    const { result } = await renderHook(() => useChallengeStatus(useStoredChallenge(USER)?.challenge ?? null, garments, wears, '2026-12-16'));

    await waitFor(() => {
      expect(result.current.state).toBe('completed');
    });
    expect(mockedComplete).toHaveBeenCalledWith('c-1');
  });

  test('a challenge past its end short of its goal stays wrapped up, with nothing recorded', async () => {
    const lapsed: Challenge = { ...RUNNING, startsOn: '2026-12-01', endsOn: '2026-12-07' };
    const { result } = await renderHook(() => useChallengeStatus(lapsed, [garment({ id: 'g-1' })], [wear('2026-12-07'), wear('2026-12-10')], '2026-12-16'));

    expect(result.current).toMatchObject({ state: 'ended', done: 1 });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedComplete).not.toHaveBeenCalled();
  });

  test('nothing is recorded while paused, short of the target, or before the wears load', async () => {
    const garments = [garment({ id: 'g-1' })];
    const wears = [wear('2026-12-14'), wear('2026-12-15')];
    const paused = await renderHook(() => useChallengeStatus({ ...RUNNING, pausedAt: '2026-12-15T12:00:00.000Z' }, garments, wears, '2026-12-16'));
    expect(paused.result.current).toMatchObject({ state: 'paused', done: 2 });
    const short = await renderHook(() => useChallengeStatus({ ...RUNNING, target: 3 }, garments, wears, '2026-12-16'));
    expect(short.result.current.done).toBe(2);
    const loading = await renderHook(() => useChallengeStatus(RUNNING, garments, null, '2026-12-16'));
    expect(loading.result.current.done).toBeNull();

    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedComplete).not.toHaveBeenCalled();
  });

  test('a failed completion is tried again on the next focus or reload', async () => {
    storeChallenge(USER, RUNNING);
    mockedComplete.mockResolvedValueOnce({ ok: false, error: 'network' });
    mockedComplete.mockResolvedValueOnce({ ok: true, challenge: { ...RUNNING, completedAt: '2026-12-16T12:00:00.000Z' } });
    const garments = [garment({ id: 'g-1' })];
    const wears = [wear('2026-12-14'), wear('2026-12-15')];

    const { rerender } = await renderHook(
      ({ retry }: { retry: number }) => useChallengeStatus(useStoredChallenge(USER)?.challenge ?? null, garments, wears, '2026-12-16', retry),
      { initialProps: { retry: 0 } },
    );
    await waitFor(() => {
      expect(mockedComplete).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      await Promise.resolve();
    });
    await rerender({ retry: 1 });

    await waitFor(() => {
      expect(mockedComplete).toHaveBeenCalledTimes(2);
    });
  });

  test("a let-go completion waits out the undo window, and an Undo inside it records nothing", async () => {
    jest.useFakeTimers();
    try {
      const letGo: Challenge = { ...RUNNING, kind: 'let_go', target: 1 };
      const donated = garment({ id: 'g-1', status: 'donated', created_at: '2026-01-10T12:00:00.000Z', left_at: '2026-12-15T12:00:00.000Z' });
      const restored = { ...donated, status: 'available' as const, left_at: null };

      const view = await renderHook(({ list }: { list: Garment[] }) => useChallengeStatus(letGo, list, [], '2026-12-16'), {
        initialProps: { list: [donated] },
      });
      expect(view.result.current.done).toBe(1);
      await act(async () => {
        jest.advanceTimersByTime(UNDO_WINDOW_MS - 1);
        await Promise.resolve();
      });
      expect(mockedComplete).not.toHaveBeenCalled();

      // Undo: the piece comes back before the window closes.
      await view.rerender({ list: [restored] });
      await act(async () => {
        jest.advanceTimersByTime(UNDO_WINDOW_MS);
        await Promise.resolve();
      });
      expect(mockedComplete).not.toHaveBeenCalled();

      // Donated again and left alone: recorded once the window has passed.
      await view.rerender({ list: [donated] });
      await act(async () => {
        jest.advanceTimersByTime(UNDO_WINDOW_MS);
        await Promise.resolve();
      });
      expect(mockedComplete).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  test("after its end, a closet share isn't recorded from today's closet", async () => {
    const lapsed: Challenge = { ...RUNNING, kind: 'closet_share', target: 10, startsOn: '2026-12-01', endsOn: '2026-12-07' };
    const { result } = await renderHook(() => useChallengeStatus(lapsed, [garment({ id: 'g-1' })], [wear('2026-12-06')], '2026-12-16'));

    expect(result.current).toMatchObject({ state: 'ended', done: 100 });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedComplete).not.toHaveBeenCalled();
  });

  test('a challenge closed long ago is not shown', async () => {
    const old = await renderHook(() => useChallengeStatus({ ...RUNNING, completedAt: '2026-11-01T12:00:00.000Z' }, [], [], '2026-12-16'));
    expect(old.result.current).toEqual({ shown: null, state: null, done: null });
  });
});
