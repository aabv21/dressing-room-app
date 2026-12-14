import { PermissionStatus } from 'expo';
import { getCalendarPermissions, requestCalendarPermissions, type PermissionResponse } from 'expo-calendar';
import { PermissionsAndroid, Platform } from 'react-native';

import { askCalendarAccess, hasCalendarAccess } from '../calendarAccess';

function response(granted: boolean, canAskAgain: boolean): PermissionResponse {
  return { granted, canAskAgain, status: granted ? PermissionStatus.GRANTED : PermissionStatus.DENIED, expires: 'never' };
}

const os = Platform.OS;
beforeEach(() => {
  jest.mocked(getCalendarPermissions).mockClear();
  jest.mocked(requestCalendarPermissions).mockClear();
});
afterEach(() => {
  Platform.OS = os;
  jest.restoreAllMocks();
});

describe('on Android', () => {
  beforeEach(() => {
    Platform.OS = 'android';
  });

  test("it checks and asks READ_CALENDAR alone, never expo-calendar's READ+WRITE request", async () => {
    const check = jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    const request = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);

    expect(await hasCalendarAccess()).toBe(false);
    expect(await askCalendarAccess()).toBe(true);

    expect(check).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.READ_CALENDAR);
    expect(request).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.READ_CALENDAR);
    expect(jest.mocked(getCalendarPermissions)).not.toHaveBeenCalled();
    expect(jest.mocked(requestCalendarPermissions)).not.toHaveBeenCalled();
  });

  test('already granted, it asks nothing', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    const request = jest.spyOn(PermissionsAndroid, 'request');
    expect(await askCalendarAccess()).toBe(true);
    expect(request).not.toHaveBeenCalled();
  });

  test('a denial or never-ask-again is no access', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    const request = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    expect(await askCalendarAccess()).toBe(false);
    request.mockResolvedValue(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
    expect(await askCalendarAccess()).toBe(false);
  });

  test('a throwing permission API is no access', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockRejectedValue(new Error('no activity'));
    expect(await hasCalendarAccess()).toBe(false);
    expect(await askCalendarAccess()).toBe(false);
  });
});

describe('on iOS', () => {
  beforeEach(() => {
    Platform.OS = 'ios';
    jest.mocked(getCalendarPermissions).mockReset();
    jest.mocked(requestCalendarPermissions).mockReset();
  });

  test('it uses full calendar access', async () => {
    jest.mocked(getCalendarPermissions).mockResolvedValue(response(true, true));
    expect(await hasCalendarAccess()).toBe(true);
    expect(await askCalendarAccess()).toBe(true);
    expect(jest.mocked(getCalendarPermissions)).toHaveBeenCalledWith();
    expect(jest.mocked(requestCalendarPermissions)).not.toHaveBeenCalled();
  });

  test('it asks only while the system still can, and takes the answer', async () => {
    jest.mocked(getCalendarPermissions).mockResolvedValue(response(false, false));
    expect(await askCalendarAccess()).toBe(false);
    expect(jest.mocked(requestCalendarPermissions)).not.toHaveBeenCalled();

    jest.mocked(getCalendarPermissions).mockResolvedValue(response(false, true));
    jest.mocked(requestCalendarPermissions).mockResolvedValue(response(true, true));
    expect(await askCalendarAccess()).toBe(true);
    expect(jest.mocked(requestCalendarPermissions)).toHaveBeenCalledWith();
  });

  test('a throwing permission API is no access', async () => {
    jest.mocked(getCalendarPermissions).mockRejectedValue(new Error('module missing'));
    expect(await hasCalendarAccess()).toBe(false);
    expect(await askCalendarAccess()).toBe(false);
  });
});
