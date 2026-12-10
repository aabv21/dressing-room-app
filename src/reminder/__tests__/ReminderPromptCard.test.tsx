import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { AccessibilityInfo, Linking } from 'react-native';

import { I18nProvider } from '../../i18n/I18nProvider';
import { allowUserKeys, kvGet, kvKeys, kvRemove } from '../../lib/kv';
import { markReminderPromptDue, reminderPromptKey } from '../reminderPrompt';
import { ReminderPromptCard } from '../ReminderPromptCard';
import { readReminder, writeReminder } from '../reminderStore';

const mocked = jest.mocked(Notifications);
const USER_ID = 'user-1';
const TITLE = 'Want a daily reminder?';

function deniedStatus(): Notifications.NotificationPermissionsStatus {
  return { granted: false, canAskAgain: false, status: 'denied', expires: 'never' } as unknown as Notifications.NotificationPermissionsStatus;
}

function grantedStatus(): Notifications.NotificationPermissionsStatus {
  return { granted: true, canAskAgain: true, status: 'granted', expires: 'never' } as unknown as Notifications.NotificationPermissionsStatus;
}

async function renderCard(userId = USER_ID): Promise<void> {
  await render(
    <I18nProvider>
      <ReminderPromptCard userId={userId} />
    </I18nProvider>,
  );
}

let announce: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  for (const key of kvKeys()) kvRemove(key);
  allowUserKeys(USER_ID);
  mocked.scheduleNotificationAsync.mockReset().mockResolvedValue('reminder-1');
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
});

test('hidden until a wear makes it due, then it asks', async () => {
  await renderCard();
  expect(screen.queryByText(TITLE)).not.toBeOnTheScreen();

  await act(async () => {
    markReminderPromptDue(USER_ID);
    await Promise.resolve();
  });

  expect(screen.getByText(TITLE)).toBeOnTheScreen();
  expect(screen.getByText(/^A notification at 7:30\sAM each day invites you to open Today\.$/)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Yes' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Not now' })).toBeOnTheScreen();
});

test('"Yes" records the answer before the permission prompt, then turns the reminder on at the stored time', async () => {
  markReminderPromptDue(USER_ID);
  // The time picked in Profile while the reminder was off.
  writeReminder(USER_ID, { enabled: false, hour: 8, minute: 15, notificationId: null, language: null });
  let grant: () => void = () => undefined;
  mocked.getPermissionsAsync.mockReturnValueOnce(
    new Promise((resolve) => {
      grant = () => {
        resolve(grantedStatus());
      };
    }),
  );
  await renderCard();

  await fireEvent.press(screen.getByRole('button', { name: 'Yes' }));
  // A kill while the system prompt is up must not ask again on the next launch.
  expect(kvGet(reminderPromptKey(USER_ID))).toBe('asked');
  await act(async () => {
    grant();
    await Promise.resolve();
  });

  await waitFor(() => {
    expect(readReminder(USER_ID)).toMatchObject({ enabled: true, hour: 8, minute: 15 });
  });
  expect(mocked.scheduleNotificationAsync).toHaveBeenCalledWith(
    expect.objectContaining({ trigger: expect.objectContaining({ type: 'daily', hour: 8, minute: 15 }) as unknown }),
  );
  expect(announce).toHaveBeenCalledWith(expect.stringMatching(/^Daily reminder set for 8:15\sAM$/));
  expect(screen.queryByText(TITLE)).not.toBeOnTheScreen();
});

test('a denied permission shows the message Profile shows, with Open settings, until closed', async () => {
  markReminderPromptDue(USER_ID);
  mocked.getPermissionsAsync.mockResolvedValueOnce(deniedStatus());
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  await renderCard();

  await fireEvent.press(screen.getByRole('button', { name: 'Yes' }));

  expect(
    await screen.findByText('Notifications are off for Dressing Room. Turn them on in Settings to get the reminder.'),
  ).toBeOnTheScreen();
  expect(mocked.scheduleNotificationAsync).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('link', { name: 'Open settings' }));
  expect(openSettings).toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByText(/Notifications are off/)).not.toBeOnTheScreen();
  expect(kvGet(reminderPromptKey(USER_ID))).toBe('asked');
});

test('a scheduling failure says so', async () => {
  markReminderPromptDue(USER_ID);
  mocked.scheduleNotificationAsync.mockRejectedValueOnce(new Error('native'));
  await renderCard();

  await fireEvent.press(screen.getByRole('button', { name: 'Yes' }));

  expect(await screen.findByText("Couldn't set the reminder. Try again.")).toBeOnTheScreen();
  expect(readReminder(USER_ID).enabled).toBe(false);
});

test('"Not now" records the answer and asks nothing', async () => {
  markReminderPromptDue(USER_ID);
  await renderCard();

  await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));

  expect(screen.queryByText(TITLE)).not.toBeOnTheScreen();
  expect(kvGet(reminderPromptKey(USER_ID))).toBe('asked');
  expect(mocked.getPermissionsAsync).not.toHaveBeenCalled();
  // Answered once: a later wear doesn't bring it back.
  markReminderPromptDue(USER_ID);
  expect(kvGet(reminderPromptKey(USER_ID))).toBe('asked');
});

test('a reminder already on hides it', async () => {
  markReminderPromptDue(USER_ID);
  writeReminder(USER_ID, { enabled: true, hour: 7, minute: 30, notificationId: 'reminder-1', language: 'en' });
  await renderCard();

  expect(screen.queryByText(TITLE)).not.toBeOnTheScreen();
});

test("another account's flag is its own", async () => {
  markReminderPromptDue('user-2');
  await renderCard();

  expect(screen.queryByText(TITLE)).not.toBeOnTheScreen();
  expect(kvGet(reminderPromptKey('user-2'))).toBe('due');
});
