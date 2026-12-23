// `quota_status` (docs/api.md#rpcs): how many of each kind of use the caller has spent on their local day,
// the stored limit, and when a counter resets if not at their midnight.
import type { SupabaseClient } from '@supabase/supabase-js';

import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import type { Database } from '../lib/database.types';
import { supabase } from '../lib/supabase';
import { QUOTA_KINDS, type QuotaCount, type QuotaKind, type QuotaStatus } from './quotaRules';

export type { QuotaCount, QuotaKind, QuotaStatus } from './quotaRules';

type Client = SupabaseClient<Database>;

const isKind = (value: unknown): value is QuotaKind => QUOTA_KINDS.some((kind) => kind === value);

/** `day` is the phone's local day (`localDate()`); throws when the read fails. */
export async function fetchQuotaStatus(day: string, client: Client = supabase): Promise<QuotaStatus> {
  const { data, error } = await client.rpc('quota_status', { p_local_day: day });
  if (error !== null) throw error;
  const status = new Map<QuotaKind, QuotaCount>();
  for (const row of data as unknown[]) {
    if (
      !isRecord(row) ||
      !isKind(row.kind) ||
      typeof row.used !== 'number' ||
      typeof row.daily_limit !== 'number' ||
      (row.resets_at !== null && typeof row.resets_at !== 'string')
    ) {
      continue;
    }
    status.set(row.kind, { used: row.used, limit: row.daily_limit, resetsAt: row.resets_at });
  }
  return status;
}
