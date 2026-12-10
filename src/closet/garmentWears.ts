// The garment detail's wear history: two reads on `wears` filtered through the outfit items, already
// indexed both ways (docs/api.md#garment-wear-history).
import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database } from '../lib/database.types';
import { supabase } from '../lib/supabase';

type Client = SupabaseClient<Database>;

/** The diary days the detail lists. */
export const HISTORY_DAYS = 10;

export type GarmentWearSummary = {
  /** Distinct local days the garment was worn on, newest first, at most `HISTORY_DAYS`. */
  days: string[];
  /** Wears from `monthStart` on (two outfits on one day count twice, like `wear_count`). */
  thisMonth: number;
};

const BY_GARMENT = 'outfits.outfit_items.garment_id';

/** Throws when either read fails. */
export async function garmentWearSummary(garmentId: string, monthStart: string, client: Client = supabase): Promise<GarmentWearSummary> {
  const [history, month] = await Promise.all([
    client
      .from('wears')
      .select('id, worn_on, outfits!inner(outfit_items!inner(garment_id))')
      .eq(BY_GARMENT, garmentId)
      .order('worn_on', { ascending: false })
      .order('created_at', { ascending: false })
      // Twice the days: a day with two outfits holding the piece still leaves ten distinct days.
      .limit(HISTORY_DAYS * 2),
    client
      .from('wears')
      .select('id, outfits!inner(outfit_items!inner(garment_id))', { count: 'exact', head: true })
      .eq(BY_GARMENT, garmentId)
      .gte('worn_on', monthStart),
  ]);
  if (history.error !== null) throw history.error;
  if (month.error !== null) throw month.error;
  const days = [...new Set(history.data.map((row) => row.worn_on))].slice(0, HISTORY_DAYS);
  return { days, thisMonth: month.count ?? 0 };
}
