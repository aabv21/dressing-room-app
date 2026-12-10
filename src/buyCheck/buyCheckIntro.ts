// "Should I buy it?"'s one-time line on what the check tells you, per account in kv `buyCheckIntro.<userId>`.
import { useEffect, useState } from 'react';

import { kvGet, kvSet } from '../lib/kv';

export function buyCheckIntroKey(userId: string): string {
  return `buyCheckIntro.${userId}`;
}

/** True for this account's first open; it stays for that visit and is marked seen at once. */
export function useBuyCheckIntro(userId: string | null): boolean {
  const [first] = useState(() => userId !== null && kvGet(buyCheckIntroKey(userId)) === null);
  useEffect(() => {
    if (userId !== null) kvSet(buyCheckIntroKey(userId), 'seen');
  }, [userId]);
  return first;
}
