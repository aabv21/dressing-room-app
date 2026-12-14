import { act, renderHook, waitFor } from '@testing-library/react-native';
import { PermissionStatus } from 'expo';
import { getCalendarPermissions, getCalendars, listEvents, type ExpoCalendar, type ExpoCalendarEvent } from 'expo-calendar';
import { AppState, type AppStateStatus } from 'react-native';

import { kvRemove } from '../../lib/kv';
import { calendarSettingKey, writeCalendarSetting } from '../calendarSetting';
import { useCalendarOccasion } from '../useCalendarOccasion';

const MONDAY = '2026-12-14';

function event(title: string, startHour: number, endHour: number): ExpoCalendarEvent {
  return {
    id: title,
    title,
    startDate: new Date(2026, 11, 14, startHour),
    endDate: new Date(2026, 11, 14, endHour),
    allDay: false,
    status: 'confirmed',
  } as unknown as ExpoCalendarEvent;
}

let appStateListeners: ((state: AppStateStatus) => void)[] = [];

beforeEach(() => {
  kvRemove(calendarSettingKey('user-1'));
  jest.mocked(getCalendarPermissions).mockReset().mockResolvedValue({ granted: true, canAskAgain: true, status: PermissionStatus.GRANTED, expires: 'never' });
  jest.mocked(getCalendars).mockReset().mockResolvedValue([{ id: 'c1', title: 'Work' } as unknown as ExpoCalendar]);
  jest.mocked(listEvents).mockReset().mockResolvedValue([event('Team standup', 9, 10)]);
  appStateListeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListeners.push(listener);
    return { remove: jest.fn() };
  });
});

afterEach(() => {
  kvRemove(calendarSettingKey('user-1'));
  jest.restoreAllMocks();
});

test('off, it reads nothing and is settled at once', async () => {
  const { result } = await renderHook(() => useCalendarOccasion('user-1', MONDAY));
  expect(result.current).toEqual({ occasion: null, settled: true });
  expect(jest.mocked(listEvents)).not.toHaveBeenCalled();
  expect(jest.mocked(getCalendarPermissions)).not.toHaveBeenCalled();
});

test('on, it is unsettled until the read answers', async () => {
  writeCalendarSetting('user-1', true);
  let answer: (events: ExpoCalendarEvent[]) => void = () => undefined;
  jest.mocked(listEvents).mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  const { result } = await renderHook(() => useCalendarOccasion('user-1', MONDAY));
  expect(result.current).toEqual({ occasion: null, settled: false });
  await act(async () => {
    answer([event('Team standup', 9, 10)]);
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(result.current).toEqual({ occasion: 'office', settled: true });
  });
});

test('returning to the foreground reads again, keeping the earlier answer meanwhile', async () => {
  writeCalendarSetting('user-1', true);
  const { result } = await renderHook(() => useCalendarOccasion('user-1', MONDAY));
  await waitFor(() => {
    expect(result.current.occasion).toBe('office');
  });

  jest.mocked(listEvents).mockResolvedValue([event('Wedding', 18, 23)]);
  await act(async () => {
    for (const listener of appStateListeners) listener('active');
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(result.current).toEqual({ occasion: 'event', settled: true });
  });
  expect(jest.mocked(listEvents)).toHaveBeenCalledTimes(2);
});

test('turning the setting off drops the occasion at once', async () => {
  writeCalendarSetting('user-1', true);
  const { result } = await renderHook(() => useCalendarOccasion('user-1', MONDAY));
  await waitFor(() => {
    expect(result.current.occasion).toBe('office');
  });
  await act(async () => {
    writeCalendarSetting('user-1', false);
    await Promise.resolve();
  });
  expect(result.current).toEqual({ occasion: null, settled: true });
});

test('not wanted (the user already chose), it reads nothing', async () => {
  writeCalendarSetting('user-1', true);
  const { result } = await renderHook(() => useCalendarOccasion('user-1', MONDAY, false));
  expect(result.current).toEqual({ occasion: null, settled: true });
  expect(jest.mocked(listEvents)).not.toHaveBeenCalled();
});

test('signed out, it reads nothing', async () => {
  const { result } = await renderHook(() => useCalendarOccasion(null, MONDAY));
  expect(result.current).toEqual({ occasion: null, settled: true });
  expect(jest.mocked(getCalendarPermissions)).not.toHaveBeenCalled();
});
