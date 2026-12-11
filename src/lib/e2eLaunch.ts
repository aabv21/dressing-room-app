import { getLinkingURL } from 'expo-linking';
import { LogBox, Platform, Settings } from 'react-native';

/**
 * Whether Maestro launched a dev build (docs/testing.md#how-the-flows-drive-the-app); a release build never is.
 * iOS: `launchApp` passes `-e2e 1`, which lands in the user defaults (`Settings`). Android: the flows open
 * `dressingroom://?e2e=1`, since `launchApp`'s arguments arrive there as intent extras only native code reads.
 */
export function isE2eLaunch(): boolean {
  if (!__DEV__) return false;
  try {
    if (Platform.OS === 'ios') return String(Settings.get('e2e')) === '1';
    if (Platform.OS !== 'android') return false;
    const url = getLinkingURL();
    return url !== null && new URL(url).searchParams.get('e2e') === '1';
  } catch {
    // No native settings or linking module (e.g. under Jest), or an unparsable link: not a Maestro launch.
    return false;
  }
}

/**
 * LogBox's toasts sit over the anchored CTAs, so a flow's tap would open the debugger instead.
 * `ignoreAllLogs` hides error toasts too; errors still reach Metro's log, so read it when a flow fails.
 */
export function quietDevToastsForE2e(): void {
  if (isE2eLaunch()) {
    LogBox.ignoreAllLogs(true);
  }
}
