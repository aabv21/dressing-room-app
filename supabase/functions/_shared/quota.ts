// The daily quota check every model-calling function makes before it spends anything.

import type { ServiceEnv } from './env.ts';
import { restJson, serviceHeaders } from './rest.ts';

type FetchFn = typeof fetch;

/**
 * `public.consume_quota` on `day`, the app's local day (the database falls back to the UTC day when
 * it's over a day off or null), against the limit stored in `public.quota_limits`; throws when the RPC
 * fails. The app's busy locks stop double taps.
 * NOTE: concurrent identical misses both spend quota and call the model; upgrade: an advisory lock on the cache key.
 */
export async function consumeQuota(
  env: ServiceEnv,
  fetchFn: FetchFn,
  userId: string,
  kind: 'rating' | 'lucky' | 'for_you' | 'trip' | 'buy_check' | 'stylist' | 'extraction' | 'detection' | 'link_import' | 'resale_draft' | 'poll',
  day: string | null,
): Promise<boolean> {
  const allowed = await restJson(fetchFn, `${env.supabaseUrl}/rest/v1/rpc/consume_quota`, {
    method: 'POST',
    headers: { ...serviceHeaders(env), 'content-type': 'application/json' },
    body: JSON.stringify({ p_user_id: userId, p_kind: kind, p_day: day }),
  });
  return allowed === true;
}
