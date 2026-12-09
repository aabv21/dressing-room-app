// Over-the-air updates: check at launch and back in the foreground, download in the background, and
// offer a restart; launch never waits for it (docs/app.md#updates-and-the-minimum-version).
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Updates from 'expo-updates';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

/** Foreground checks run at most this often; the launch check always runs. */
export const UPDATE_CHECK_INTERVAL_MS = 30 * 60_000;

/** Off in a dev build (the API rejects there) and in Expo Go; on in a release build with updates configured. */
export function updatesSupported(dev: boolean = __DEV__): boolean {
  return !dev && Updates.isEnabled && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
}

export type UpdateReadyOptions = { enabled?: boolean; now?: () => number };

/** Whether a newer update (or the owner's rollback) is now downloaded; false on any failure. */
async function downloadUpdate(): Promise<boolean> {
  try {
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable && !result.isRollBackToEmbedded) return false;
    const fetched = await Updates.fetchUpdateAsync();
    return fetched.isNew || fetched.isRollBackToEmbedded;
  } catch {
    // Offline or the update server unreachable: the next foreground after the interval tries again.
    return false;
  }
}

/** `ready` once an update is downloaded; `restart` loads it. */
export function useUpdateReady(options: UpdateReadyOptions = {}): { ready: boolean; restart: () => void } {
  const enabled = options.enabled ?? updatesSupported();
  const now = options.now ?? Date.now;
  const [ready, setReady] = useState(false);
  const clock = useRef(now);
  useEffect(() => {
    clock.current = now;
  });

  useEffect(() => {
    if (!enabled) return undefined;
    let mounted = true;
    let lastCheck: number | null = null;
    let busy = false;
    let found = false;
    const check = (): void => {
      if (found || busy) return;
      busy = true;
      lastCheck = clock.current();
      void downloadUpdate().then((downloaded) => {
        busy = false;
        found = downloaded;
        if (downloaded && mounted) setReady(true);
      });
    };
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && (lastCheck === null || clock.current() - lastCheck >= UPDATE_CHECK_INTERVAL_MS)) check();
    });
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [enabled]);

  const restart = useCallback(() => {
    Updates.reloadAsync().catch(() => undefined);
  }, []);

  return { ready, restart };
}
