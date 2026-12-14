import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, type AppStateStatus } from 'react-native';

import { I18nProvider } from '../../i18n/I18nProvider';
import { kvGet, kvRemove } from '../../lib/kv';
import { askCalendarAccess, hasCalendarAccess } from '../calendarAccess';
import { CalendarSection } from '../CalendarSection';
import { calendarSettingKey, writeCalendarSetting } from '../calendarSetting';

jest.mock('../calendarAccess', () => ({ askCalendarAccess: jest.fn(), hasCalendarAccess: jest.fn() }));

const USER_ID = 'user-1';
const NOTE =
  "Today's occasion is filled in from your events, read on this phone. They never leave it: only the occasion does, as if you'd picked it. Your own pick always wins.";
const DENIED = 'Calendar access is off for Dressing Room. Turn it on in Settings to fill in the occasion.';

let appStateListeners: ((state: AppStateStatus) => void)[] = [];
let announce: jest.SpyInstance;

async function renderSection(): Promise<void> {
  await render(
    <I18nProvider>
      <CalendarSection userId={USER_ID} />
    </I18nProvider>,
  );
}

function calendarSwitch() {
  return screen.getByRole('switch', { name: 'Use my calendar' });
}

beforeEach(() => {
  kvRemove(calendarSettingKey(USER_ID));
  jest.mocked(askCalendarAccess).mockReset().mockResolvedValue(true);
  jest.mocked(hasCalendarAccess).mockReset().mockResolvedValue(true);
  appStateListeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListeners.push(listener);
    return { remove: jest.fn() };
  });
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
});

afterEach(() => {
  kvRemove(calendarSettingKey(USER_ID));
  jest.restoreAllMocks();
});

test('off by default, with the note saying the events stay on the phone', async () => {
  await renderSection();
  expect(calendarSwitch()).not.toBeChecked();
  expect(screen.getByText(NOTE)).toBeOnTheScreen();
  expect(screen.queryByText(DENIED)).toBeNull();
});

test('it asks nothing until the switch is touched', async () => {
  await renderSection();
  await act(async () => {
    await Promise.resolve();
  });
  expect(jest.mocked(askCalendarAccess)).not.toHaveBeenCalled();
  expect(jest.mocked(hasCalendarAccess)).not.toHaveBeenCalled();
});

test('turning it on asks for access and, granted, stays on', async () => {
  await renderSection();
  await fireEvent(calendarSwitch(), 'valueChange', true);

  await waitFor(() => {
    expect(calendarSwitch()).toBeChecked();
  });
  expect(jest.mocked(askCalendarAccess)).toHaveBeenCalledTimes(1);
  expect(kvGet(calendarSettingKey(USER_ID))).toBe('on');
  expect(announce).toHaveBeenCalledWith("Today's occasion will come from your calendar");
  expect(screen.queryByText(DENIED)).toBeNull();
});

test('denied: the switch stays off and Open settings shows', async () => {
  jest.mocked(askCalendarAccess).mockResolvedValue(false);
  jest.mocked(hasCalendarAccess).mockResolvedValue(false);
  await renderSection();
  await fireEvent(calendarSwitch(), 'valueChange', true);

  expect(await screen.findByText(DENIED)).toBeOnTheScreen();
  expect(calendarSwitch()).not.toBeChecked();
  expect(kvGet(calendarSettingKey(USER_ID))).toBeNull();
  expect(screen.getByRole('link', { name: 'Open settings' })).toBeOnTheScreen();
  expect(announce).toHaveBeenCalledWith(DENIED);
});

test('on but access revoked later: it says so and offers Open settings, staying on', async () => {
  writeCalendarSetting(USER_ID, true);
  jest.mocked(hasCalendarAccess).mockResolvedValue(false);
  await renderSection();

  expect(await screen.findByText(DENIED)).toBeOnTheScreen();
  expect(calendarSwitch()).toBeChecked();
  expect(screen.getByRole('link', { name: 'Open settings' })).toBeOnTheScreen();
});

test('access granted again in Settings clears the message on return to the app', async () => {
  writeCalendarSetting(USER_ID, true);
  jest.mocked(hasCalendarAccess).mockResolvedValue(false);
  await renderSection();
  await screen.findByText(DENIED);

  jest.mocked(hasCalendarAccess).mockResolvedValue(true);
  await act(async () => {
    for (const listener of appStateListeners) listener('active');
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(screen.queryByText(DENIED)).toBeNull();
  });
});

test('refused, then allowed in Settings: back in the app the message goes and the switch waits, off', async () => {
  jest.mocked(askCalendarAccess).mockResolvedValue(false);
  jest.mocked(hasCalendarAccess).mockResolvedValue(false);
  await renderSection();
  await fireEvent(calendarSwitch(), 'valueChange', true);
  await screen.findByText(DENIED);

  jest.mocked(hasCalendarAccess).mockResolvedValue(true);
  await act(async () => {
    for (const listener of appStateListeners) listener('active');
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(screen.queryByText(DENIED)).toBeNull();
  });
  expect(calendarSwitch()).not.toBeChecked();
  expect(kvGet(calendarSettingKey(USER_ID))).toBeNull();
});

test('turning it off removes the setting and its message', async () => {
  writeCalendarSetting(USER_ID, true);
  jest.mocked(hasCalendarAccess).mockResolvedValue(false);
  await renderSection();
  await screen.findByText(DENIED);

  await fireEvent(calendarSwitch(), 'valueChange', false);
  await waitFor(() => {
    expect(calendarSwitch()).not.toBeChecked();
  });
  expect(kvGet(calendarSettingKey(USER_ID))).toBeNull();
  expect(screen.queryByText(DENIED)).toBeNull();
  expect(announce).toHaveBeenCalledWith('Calendar off');
});
