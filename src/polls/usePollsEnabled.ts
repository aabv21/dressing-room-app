// Whether polls are on: the owner's `polls` flag, read once per mount; off until it answers and when it fails
// (docs/app.md#polls-srcpolls).
import { useEffect, useState } from 'react';

import { fetchPublicAppConfig, type PublicAppConfig } from '../lib/publicAppConfig';

export function usePollsEnabled(read: () => Promise<PublicAppConfig> = fetchPublicAppConfig): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    read().then(
      (config) => {
        if (active) setEnabled(config.polls);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [read]);
  return enabled;
}
