import { act, renderHook } from '@testing-library/react-native';
import { randomUUID } from 'expo-crypto';
import { AccessibilityInfo } from 'react-native';

import { kvGet, kvRemove } from '../../lib/kv';
import type { RequestResult } from '../../lib/requestResult';
import { markReminderPromptAsked, reminderPromptKey } from '../../reminder/reminderPrompt';
import { reminderKey, writeReminder } from '../../reminder/reminderStore';
import { deleteWear } from '../../stats/wearsRepository';
import { logWear } from '../outfitRepository';
import { flushWearQueue, queuedWears, wearQueueKey } from '../wearQueue';
import { isWornToday, wornTodayKey } from '../wornToday';
import { SCREEN_READER_UNDO_WINDOW_MS, UNDO_WINDOW_MS, useWearLog } from '../useWearLog';

jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('../outfitRepository', () => ({ logWear: jest.fn() }));
jest.mock('../../stats/wearsRepository', () => ({ deleteWear: jest.fn() }));
jest.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
const mockRefresh = jest.fn(() => Promise.resolve());
jest.mock('../../closet/ClosetProvider', () => ({ useCloset: () => ({ refresh: mockRefresh }) }));

const USER = 'user-1';
const DAY = '2026-11-08';
const OUTFIT = ['g1', 'g2'];
const send = jest.mocked(logWear);
const remove = jest.mocked(deleteWear);
const uuid = jest.mocked(randomUUID);

let announce: jest.SpyInstance;
let screenReader: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  remove.mockReset();
  let n = 0;
  uuid.mockImplementation(() => `wear-${String(++n)}`);
  kvRemove(wearQueueKey(USER));
  kvRemove(wornTodayKey(USER));
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  screenReader = jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
});

afterEach(() => {
  jest.useRealTimers();
});

async function setup() {
  return renderHook(() => useWearLog(DAY));
}

test('logs the wear once, marks the outfit logged and refreshes the closet', async () => {
  send.mockResolvedValue({ ok: true });
  const { result } = await setup();

  let status: string | undefined;
  await act(async () => {
    status = await result.current.log(OUTFIT, 'office', 82);
  });

  expect(status).toBe('logged');
  expect(send).toHaveBeenCalledWith({ wearId: 'wear-1', garmentIds: OUTFIT, wornOn: DAY, occasion: 'office', score: 82 });
  expect(result.current.isLogged(OUTFIT)).toBe(true);
  expect(result.current.busy).toBe(false);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  // A screen reader user hears that Undo is there, or would miss it.
  expect(announce).toHaveBeenCalledWith('Logged. Undo available.');
});

test('a second tap while one wear is sending is ignored', async () => {
  let answer: (result: RequestResult) => void = () => undefined;
  send.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  const { result } = await setup();

  let second: string | undefined;
  await act(async () => {
    void result.current.log(OUTFIT, null);
    second = await result.current.log(OUTFIT, null);
  });
  expect(result.current.busy).toBe(true);
  await act(async () => {
    answer({ ok: true });
    await Promise.resolve();
  });

  expect(second).toBe('ignored');
  expect(send).toHaveBeenCalledTimes(1);
});

test('a failure is kept for that outfit and announced, and the retry reuses the wear id', async () => {
  send.mockResolvedValueOnce({ ok: false, error: 'unknown' }).mockResolvedValueOnce({ ok: true });
  const { result } = await setup();

  await act(async () => {
    expect(await result.current.log(OUTFIT, null)).toBe('failed');
  });
  expect(result.current.errorFor(OUTFIT)).toBe('unknown');
  expect(result.current.errorFor(['g3', 'g4'])).toBeNull();
  expect(announce).toHaveBeenCalledWith('Something went wrong. Try again.');

  await act(async () => {
    await result.current.log(['g3', 'g4'], null);
  });
  await act(async () => {
    await result.current.log(OUTFIT, null);
  });

  const ids = send.mock.calls.map(([input]) => input.wearId);
  expect(ids).toEqual(['wear-1', 'wear-2', 'wear-1']);
  expect(result.current.errorFor(OUTFIT)).toBeNull();
});

test('the same outfit in another order is the same wear: its retry reuses the id and sees the error', async () => {
  send.mockResolvedValueOnce({ ok: false, error: 'unknown' }).mockResolvedValueOnce({ ok: true });
  const { result } = await setup();

  await act(async () => {
    await result.current.log(['g1', 'g2'], null);
  });
  expect(result.current.errorFor(['g2', 'g1'])).toBe('unknown');
  await act(async () => {
    await result.current.log(['g2', 'g1'], null);
  });

  expect(send.mock.calls.map(([input]) => input.wearId)).toEqual(['wear-1', 'wear-1']);
});

test('clearError hides the failure', async () => {
  send.mockResolvedValue({ ok: false, error: 'invalid' });
  const { result } = await setup();
  await act(async () => {
    await result.current.log(OUTFIT, null);
  });

  await act(async () => {
    result.current.clearError();
    await Promise.resolve();
  });

  expect(result.current.errorFor(OUTFIT)).toBeNull();
});

test('offline the wear is queued, shown logged with its note, announced, and the closet left alone', async () => {
  send.mockResolvedValue({ ok: false, error: 'network' });
  const { result } = await setup();

  await act(async () => {
    expect(await result.current.log(OUTFIT, null)).toBe('queued');
  });

  expect(queuedWears(USER).map((wear) => wear.wearId)).toEqual(['wear-1']);
  expect(result.current.isLogged(OUTFIT)).toBe(true);
  expect(result.current.isQueued(OUTFIT)).toBe(true);
  expect(result.current.isQueued(['g3'])).toBe(false);
  expect(announce).toHaveBeenCalledWith("Logged — it syncs when you're back online.");
  expect(mockRefresh).not.toHaveBeenCalled();
});

test('a wear that lands after unmount still marks the outfit logged, without setting state', async () => {
  const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  let answer: (result: RequestResult) => void = () => undefined;
  send.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  const { result, unmount } = await setup();
  await act(async () => {
    void result.current.log(OUTFIT, null);
    await Promise.resolve();
  });

  await unmount();
  await act(async () => {
    answer({ ok: true });
    await Promise.resolve();
  });

  expect(isWornToday(USER, DAY, OUTFIT)).toBe(true);
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

describe('undo', () => {
  test('undoes a sent wear: deletes it on the server, unmarks the outfit and refreshes the closet', async () => {
    send.mockResolvedValue({ ok: true });
    remove.mockResolvedValue({ ok: true });
    const { result } = await setup();
    await act(async () => {
      await result.current.log(OUTFIT, null, 82);
    });
    expect(result.current.canUndo(OUTFIT)).toBe(true);
    expect(result.current.canUndo(['g3'])).toBe(false);

    let status: string | undefined;
    await act(async () => {
      status = await result.current.undo(OUTFIT);
    });

    expect(status).toBe('undone');
    expect(remove).toHaveBeenCalledWith('user-1', 'wear-1');
    expect(result.current.isLogged(OUTFIT)).toBe(false);
    expect(isWornToday(USER, DAY, OUTFIT)).toBe(false);
    expect(result.current.canUndo(OUTFIT)).toBe(false);
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith('Removed from your Diary.');
  });

  test('undoes a queued wear by taking it out of the queue, with no request', async () => {
    send.mockResolvedValue({ ok: false, error: 'network' });
    const { result } = await setup();
    await act(async () => {
      await result.current.log(OUTFIT, null);
    });

    await act(async () => {
      expect(await result.current.undo(OUTFIT)).toBe('undone');
    });

    expect(remove).not.toHaveBeenCalled();
    expect(queuedWears(USER)).toEqual([]);
    expect(result.current.isLogged(OUTFIT)).toBe(false);
    expect(result.current.isQueued(OUTFIT)).toBe(false);
  });

  test('is offered for five seconds after the wear, then no longer', async () => {
    jest.useFakeTimers();
    send.mockResolvedValue({ ok: true });
    const { result } = await setup();
    await act(async () => {
      await result.current.log(OUTFIT, null);
    });

    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS - 1);
      await Promise.resolve();
    });
    expect(result.current.canUndo(OUTFIT)).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(1);
      await Promise.resolve();
    });
    expect(result.current.canUndo(OUTFIT)).toBe(false);
    await act(async () => {
      expect(await result.current.undo(OUTFIT)).toBe('ignored');
    });
    expect(remove).not.toHaveBeenCalled();
    expect(UNDO_WINDOW_MS).toBe(5000);
  });

  test('a failed undo keeps the wear, says so, and offers Undo again for a new window', async () => {
    jest.useFakeTimers();
    send.mockResolvedValue({ ok: true });
    remove.mockResolvedValueOnce({ ok: false, error: 'network' }).mockResolvedValueOnce({ ok: true });
    const { result } = await setup();
    await act(async () => {
      await result.current.log(OUTFIT, null);
    });
    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS - 1000);
      await Promise.resolve();
    });

    await act(async () => {
      expect(await result.current.undo(OUTFIT)).toBe('failed');
    });

    expect(result.current.isLogged(OUTFIT)).toBe(true);
    expect(result.current.undoFailedFor(OUTFIT)).toBe(true);
    expect(result.current.errorFor(OUTFIT)).toBeNull();
    expect(announce).toHaveBeenLastCalledWith("Couldn't undo. You can delete it from your Diary.");
    // The window starts over, so the retry isn't cut short.
    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS - 1);
      await Promise.resolve();
    });
    expect(result.current.canUndo(OUTFIT)).toBe(true);
    await act(async () => {
      expect(await result.current.undo(OUTFIT)).toBe('undone');
    });
    expect(result.current.undoFailedFor(OUTFIT)).toBe(false);
  });

  test('a queued wear a flush is sending right now: the delete finds no row yet, so Undo stays for a retry', async () => {
    send.mockResolvedValueOnce({ ok: false, error: 'network' });
    const { result } = await setup();
    await act(async () => {
      await result.current.log(OUTFIT, null);
    });
    // The flush takes the wear: dequeueWear now refuses it, and the server doesn't have it yet.
    let landed: (outcome: RequestResult) => void = () => undefined;
    const flush = flushWearQueue(USER, {
      send: () =>
        new Promise((resolve) => {
          landed = resolve;
        }),
      sessionUserId: () => USER,
    });
    remove.mockResolvedValueOnce({ ok: false, error: 'unknown' });

    await act(async () => {
      expect(await result.current.undo(OUTFIT)).toBe('failed');
    });
    expect(remove).toHaveBeenCalledWith('user-1', 'wear-1');
    expect(result.current.canUndo(OUTFIT)).toBe(true);
    expect(result.current.isLogged(OUTFIT)).toBe(true);

    await act(async () => {
      landed({ ok: true });
      await flush;
    });
    remove.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      expect(await result.current.undo(OUTFIT)).toBe('undone');
    });
    expect(result.current.isLogged(OUTFIT)).toBe(false);
  });

  test('with a screen reader on, Undo stays for 15 seconds', async () => {
    jest.useFakeTimers();
    screenReader.mockResolvedValue(true);
    send.mockResolvedValue({ ok: true });
    const { result } = await setup();
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await result.current.log(OUTFIT, null);
    });

    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS);
      await Promise.resolve();
    });
    expect(result.current.canUndo(OUTFIT)).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(SCREEN_READER_UNDO_WINDOW_MS - UNDO_WINDOW_MS);
      await Promise.resolve();
    });
    expect(result.current.canUndo(OUTFIT)).toBe(false);
    expect(SCREEN_READER_UNDO_WINDOW_MS).toBe(15000);
  });
});

describe('the daily reminder prompt', () => {
  beforeEach(() => {
    kvRemove(reminderPromptKey(USER));
    kvRemove(reminderKey(USER));
  });

  test.each([
    ['logged', { ok: true } as const],
    ['queued', { ok: false, error: 'network' } as const],
  ])('a %s wear makes it due', async (expected, answer) => {
    send.mockResolvedValue(answer);
    const { result } = await setup();
    await act(async () => {
      expect(await result.current.log(OUTFIT, null)).toBe(expected);
    });

    expect(kvGet(reminderPromptKey(USER))).toBe('due');
  });

  test('a reminder setting already stored (Profile was used, on or off) means the choice was seen', async () => {
    send.mockResolvedValue({ ok: true });
    writeReminder(USER, { enabled: false, hour: 6, minute: 30, notificationId: null, language: null });
    const { result } = await setup();
    await act(async () => {
      await result.current.log(OUTFIT, null);
    });

    expect(kvGet(reminderPromptKey(USER))).toBeNull();
  });

  test('a failed wear leaves it alone', async () => {
    send.mockResolvedValue({ ok: false, error: 'unknown' });
    const { result } = await setup();
    await act(async () => {
      await result.current.log(OUTFIT, null);
    });

    expect(kvGet(reminderPromptKey(USER))).toBeNull();
  });

  test('with the reminder already on, or the prompt answered, nothing changes', async () => {
    send.mockResolvedValue({ ok: true });
    writeReminder(USER, { enabled: true, hour: 7, minute: 30, notificationId: 'reminder-1', language: 'en' });
    const { result } = await setup();
    await act(async () => {
      await result.current.log(OUTFIT, null);
    });
    expect(kvGet(reminderPromptKey(USER))).toBeNull();

    kvRemove(reminderKey(USER));
    markReminderPromptAsked(USER);
    await act(async () => {
      await result.current.log(['g3', 'g4'], null);
    });
    expect(kvGet(reminderPromptKey(USER))).toBe('asked');
  });
});
