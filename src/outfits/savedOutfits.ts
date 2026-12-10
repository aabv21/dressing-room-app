import type { SupabaseClient } from '@supabase/supabase-js';

import type { Occasion } from '../closet/catalog';
import type { Database } from '../lib/database.types';
import { runRequest, type RequestResult } from '../lib/requestResult';
import { supabase } from '../lib/supabase';
import type { OutfitDetails } from './outfitRepository';
import { SAVED_LIMIT } from './savedList';

type Client = SupabaseClient<Database>;

export type SavedOutfit = {
  id: string;
  savedAt: string;
  score: number | null;
  garmentIds: string[];
  name: string | null;
  occasion: Occasion | null;
};

type SavedRow = {
  id: string;
  saved_at: string;
  score: number | null;
  name: string | null;
  occasion: Occasion | null;
  outfit_items: { garment_id: string }[];
};


/** The caller's saved outfits (RLS: own rows), newest first; throws on failure. */
export async function listSavedOutfits(client: Client = supabase): Promise<SavedOutfit[]> {
  const { data, error } = await client
    .from('outfits')
    .select('id, saved_at, score, name, occasion, outfit_items(garment_id)')
    .not('saved_at', 'is', null)
    .order('saved_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(SAVED_LIMIT);
  if (error !== null) {
    throw error;
  }
  return (data as SavedRow[]).map((row) => ({
    id: row.id,
    savedAt: row.saved_at,
    score: row.score,
    garmentIds: row.outfit_items.map((item) => item.garment_id),
    name: row.name,
    occasion: row.occasion,
  }));
}

const reachedRow = ({ data }: { data?: unknown }): boolean => Array.isArray(data) && data.length > 0;

/** Only these two columns are the client's (`outfits_update_saved_own`); a worn or foreign outfit matches no row. */
export function renameSavedOutfit(id: string, details: OutfitDetails, client: Client = supabase): Promise<RequestResult> {
  return runRequest(
    () => client.from('outfits').update({ name: details.name, occasion: details.occasion }).eq('id', id).select('id'),
    reachedRow,
  );
}

/** Its items cascade; a worn or foreign outfit matches no row (docs/database.md), which is an error. */
export function deleteSavedOutfit(id: string, client: Client = supabase): Promise<RequestResult> {
  return runRequest(() => client.from('outfits').delete().eq('id', id).select('id'), reachedRow);
}
