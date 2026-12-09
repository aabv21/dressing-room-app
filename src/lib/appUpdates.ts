// Over-the-air updates: native checks at launch, this checks back in the foreground, and both offer a
// restart once an update is downloaded; launch never waits (docs/app.md#updates-and-the-minimum-version).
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

/** `checkOnMount`: check at once (the error screen, which can't wait for the next foreground). */
export type UpdateReadyOptions = { enabled?: boolean; now?: () => number; checkOnMount?: boolean };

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

/**
 * `ready` once an update is downloaded, by the native check at launch (`ON_LOAD`) or by this hook's
 * own check back in the foreground; `restart` loads it. It never checks while the native startup
 * check is still running, so the two can't collide.
 */
export function useUpdateReady(options: UpdateReadyOptions = {}): { ready: boolean; restart: () => void } {
  const enabled = options.enabled ?? updatesSupported();
  const checkOnMount = options.checkOnMount ?? false;
  const now = options.now ?? Date.now;
  const native = Updates.useUpdates();
  const [fetched, setFetched] = useState(false);
  const clock = useRef(now);
  const startupRunning = useRef(native.isStartupProcedureRunning);
  const pending = useRef(native.isUpdatePending);
  useEffect(() => {
    clock.current = now;
    startupRunning.current = native.isStartupProcedureRunning;
    pending.current = native.isUpdatePending;
  });

  useEffect(() => {
    if (!enabled) return undefined;
    let mounted = true;
    // The native check just ran at launch, so the first foreground check waits the full interval.
    let lastCheck = clock.current();
    let busy = false;
    let found = false;
    const check = (): void => {
      if (found || busy || pending.current || startupRunning.current) return;
      busy = true;
      lastCheck = clock.current();
      void downloadUpdate().then((downloaded) => {
        busy = false;
        found = downloaded;
        if (downloaded && mounted) setFetched(true);
      });
    };
    if (checkOnMount) check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && clock.current() - lastCheck >= UPDATE_CHECK_INTERVAL_MS) check();
    });
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [enabled, checkOnMount]);

  const restart = useCallback(() => {
    Updates.reloadAsync().catch(() => undefined);
  }, []);

  return { ready: enabled && (native.isUpdatePending || fetched), restart };
}
