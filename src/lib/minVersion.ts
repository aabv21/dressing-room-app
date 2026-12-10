// The launch check against `min_app_version()`: an older build is asked to update; a check that fails
// or can't compare never blocks (docs/app.md#updates-and-the-minimum-version).
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

import { installedVersion, isBelowMinimum } from './appVersion';
import type { Database } from './database.types';
import { supabase } from './supabase';

export type MinVersionClient = SupabaseClient<Database>;

/** The server's minimum version, or null when it can't be read. */
export async function fetchMinAppVersion(client: MinVersionClient = supabase): Promise<string | null> {
  try {
    const { data, error } = await client.rpc('min_app_version');
    return error === null && typeof data === 'string' ? data : null;
  } catch {
    return null;
  }
}

/** `'blocked'` once the server says this build is too old; `'ok'` before then and on any failure. */
export function useMinVersionGate(
  client: MinVersionClient = supabase,
  installed: string | null = installedVersion(),
): 'ok' | 'blocked' {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let mounted = true;
    void fetchMinAppVersion(client).then((minimum) => {
      if (mounted && isBelowMinimum(installed, minimum)) setBlocked(true);
    });
    return () => {
      mounted = false;
    };
  }, [client, installed]);
  return blocked ? 'blocked' : 'ok';
}
