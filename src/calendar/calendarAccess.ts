// Calendar read access. Android asks READ_CALENDAR alone: expo-calendar's own calls pair it with the
// blocked WRITE_CALENDAR and so never report granted (docs/native-config.md#calendar).
import { getCalendarPermissions, requestCalendarPermissions } from 'expo-calendar';
import { PermissionsAndroid, Platform } from 'react-native';

const READ = PermissionsAndroid.PERMISSIONS.READ_CALENDAR;

/** Whether today's events can be read now; never prompts, and any error is no access. */
export async function hasCalendarAccess(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') return await PermissionsAndroid.check(READ);
    return (await getCalendarPermissions()).granted;
  } catch {
    return false;
  }
}

/** Asks only when the system still can (a permanent denial is left to Settings); any error is no access. */
export async function askCalendarAccess(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      if (await PermissionsAndroid.check(READ)) return true;
      return (await PermissionsAndroid.request(READ)) === PermissionsAndroid.RESULTS.GRANTED;
    }
    const current = await getCalendarPermissions();
    if (current.granted) return true;
    if (!current.canAskAgain) return false;
    return (await requestCalendarPermissions()).granted;
  } catch {
    return false;
  }
}
