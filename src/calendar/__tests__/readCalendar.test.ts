// The calendar read on iOS's path (jest-expo's default platform); Android's access is calendarAccess.test.ts's.
import { PermissionStatus } from 'expo';
import { EntityTypes, getCalendarPermissions, getCalendars, listEvents, type ExpoCalendar, type ExpoCalendarEvent, type PermissionResponse } from 'expo-calendar';

import { calendarOccasion } from '../readCalendar';

const MONDAY = '2026-12-14';

const granted: PermissionResponse = { granted: true, canAskAgain: true, status: PermissionStatus.GRANTED, expires: 'never' };
const denied: PermissionResponse = { granted: false, canAskAgain: true, status: PermissionStatus.DENIED, expires: 'never' };

function calendar(id: string, isVisible?: boolean): ExpoCalendar {
  return { id, title: `Calendar ${id}`, ...(isVisible === undefined ? {} : { isVisible }) } as unknown as ExpoCalendar;
}

function event(title: string, startDate: string | Date, endDate: string | Date, extra: Record<string, unknown> = {}): ExpoCalendarEvent {
  return { id: title, title, startDate, endDate, allDay: false, status: 'confirmed', ...extra } as unknown as ExpoCalendarEvent;
}

beforeEach(() => {
  jest.mocked(getCalendarPermissions).mockReset().mockResolvedValue(granted);
  jest.mocked(getCalendars).mockReset().mockResolvedValue([calendar('work')]);
  jest.mocked(listEvents).mockReset().mockResolvedValue([]);
});

test('without access it reads nothing', async () => {
  jest.mocked(getCalendarPermissions).mockResolvedValue(denied);
  expect(await calendarOccasion(MONDAY)).toBeNull();
  expect(jest.mocked(getCalendars)).not.toHaveBeenCalled();
  expect(jest.mocked(listEvents)).not.toHaveBeenCalled();
});

test("it lists today's local day from visible event calendars only", async () => {
  const work = calendar('work');
  const shown = calendar('family', true);
  jest.mocked(getCalendars).mockResolvedValue([work, calendar('hidden', false), shown]);
  await calendarOccasion(MONDAY);
  expect(jest.mocked(getCalendars)).toHaveBeenCalledWith(EntityTypes.EVENT);
  expect(jest.mocked(listEvents)).toHaveBeenCalledWith([work, shown], new Date(2026, 11, 14), new Date(2026, 11, 15));
});

test('no visible calendar: nothing listed', async () => {
  jest.mocked(getCalendars).mockResolvedValue([calendar('hidden', false)]);
  expect(await calendarOccasion(MONDAY)).toBeNull();
  expect(jest.mocked(listEvents)).not.toHaveBeenCalled();
});

test('it derives the occasion from the events, dropping canceled ones', async () => {
  jest.mocked(listEvents).mockResolvedValue([
    event('Wedding', new Date(2026, 11, 14, 18), new Date(2026, 11, 14, 23), { status: 'canceled' }),
    event('Team standup', new Date(2026, 11, 14, 9), new Date(2026, 11, 14, 9, 15)),
  ]);
  expect(await calendarOccasion(MONDAY)).toBe('office');
});

test("iOS's 'cancelled' and Android's 'canceled' are both dropped", async () => {
  jest.mocked(listEvents).mockResolvedValue([
    event('Wedding', new Date(2026, 11, 14, 18), new Date(2026, 11, 14, 23), { status: 'cancelled' }),
    event('Gala', new Date(2026, 11, 14, 18), new Date(2026, 11, 14, 23), { status: 'canceled' }),
    event('Team standup', new Date(2026, 11, 14, 9), new Date(2026, 11, 14, 9, 15)),
  ]);
  expect(await calendarOccasion(MONDAY)).toBe('office');
});

test("the native side's ISO strings are read as dates, and an unreadable one is skipped", async () => {
  jest.mocked(listEvents).mockResolvedValue([
    event('Wedding', 'not a date', '2026-12-14T23:00:00.000Z'),
    event('Yoga', '2026-12-15T00:00:00.000Z', '2026-12-15T01:00:00.000Z'),
  ]);
  // 00:00 UTC is 19:00 in Bogotá.
  expect(await calendarOccasion(MONDAY)).toBe('sport');
});

test('an all-day event keeps its flag', async () => {
  jest.mocked(listEvents).mockResolvedValue([
    event('Ana', '2026-12-14T00:00:00.000Z', '2026-12-15T00:00:00.000Z', { allDay: true }),
  ]);
  // Timed, it would be an unmatched event in work hours (the office); all-day, it's nothing.
  expect(await calendarOccasion(MONDAY)).toBeNull();
});

test('any error is null and goes nowhere', async () => {
  const error = jest.spyOn(console, 'error');
  const warn = jest.spyOn(console, 'warn');
  const log = jest.spyOn(console, 'log');
  jest.mocked(listEvents).mockRejectedValue(new Error('Team standup'));
  expect(await calendarOccasion(MONDAY)).toBeNull();
  jest.mocked(getCalendars).mockRejectedValue(new Error('Calendar work'));
  expect(await calendarOccasion(MONDAY)).toBeNull();
  expect(error).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
  error.mockRestore();
  warn.mockRestore();
  log.mockRestore();
});
