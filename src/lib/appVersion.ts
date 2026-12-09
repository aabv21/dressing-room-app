// The installed build's version and the update it runs: for the minimum-version check, Profile's
// About and the crash reports.
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';

/**
 * A dev build reports `app.json`'s version (its native one is whatever the last prebuild wrote); a
 * release build reports the binary's own, since an update's config can name a version it doesn't have.
 */
export function installedVersion(dev: boolean = __DEV__): string | null {
  const configVersion = Constants.expoConfig?.version ?? null;
  if (dev) return configVersion;
  return Application.nativeApplicationVersion ?? configVersion;
}

/**
 * The running update and its channel, both null in a dev build. `embedded`: the build's own bundle,
 * whose id expo-updates reports too, so `updateId` is null then and only a downloaded update has one.
 */
export function runningUpdate(): { updateId: string | null; channel: string | null; embedded: boolean } {
  const embedded = Updates.isEmbeddedLaunch;
  return { updateId: embedded ? null : Updates.updateId, channel: Updates.channel, embedded };
}

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

function partsOf(version: string): number[] | null {
  const match = VERSION.exec(version);
  return match === null ? null : match.slice(1).map(Number);
}

/** Sign of `a` − `b` for plain numeric `X.Y.Z` versions; null when either is anything else. */
export function compareVersions(a: string, b: string): number | null {
  const left = partsOf(a);
  const right = partsOf(b);
  if (left === null || right === null) return null;
  const difference = left.map((part, i) => part - (right.at(i) ?? 0)).find((value) => value !== 0) ?? 0;
  return Math.sign(difference);
}

/** True only when both are plain versions and `installed` is older: a check that can't tell never blocks. */
export function isBelowMinimum(installed: string | null, minimum: string | null): boolean {
  if (installed === null || minimum === null) return false;
  return compareVersions(installed, minimum) === -1;
}
