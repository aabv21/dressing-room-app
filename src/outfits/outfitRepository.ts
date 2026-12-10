import type { SupabaseClient } from '@supabase/supabase-js';

import type { Occasion } from '../closet/catalog';
import type { Database } from '../lib/database.types';
import { runRequest, type RequestResult } from '../lib/requestResult';
import { supabase } from '../lib/supabase';

type Client = SupabaseClient<Database>;

export type LogWearInput = {
  /** Generated once per tap and reused on retry: `log_wear` is idempotent per `p_wear_id`. */
  wearId: string;
  garmentIds: readonly string[];
  wornOn: string;
  occasion: Occasion | null;
  score: number | null;
};

/**
 * `log_wear`'s own refusals (a garment not the caller's or gone; too few garments) can't succeed on
 * retry. Matched by message: its 42501 would otherwise read like a missing session's, which can.
 */
const isLogWearRefusal = (error: { message?: string }): boolean => error.message?.startsWith('log_wear') === true;

/** Retrying with the same `wearId` is safe. */
export function logWear(input: LogWearInput, client: Client = supabase): Promise<RequestResult> {
  return runRequest(
    () =>
      client.rpc('log_wear', {
        p_wear_id: input.wearId,
        p_garment_ids: [...input.garmentIds],
        p_worn_on: input.wornOn,
        ...(input.occasion !== null && { p_occasion: input.occasion }),
        ...(input.score !== null && { p_score: input.score }),
      }),
    undefined,
    isLogWearRefusal,
  );
}

/** A saved outfit's optional name (trimmed by `outfitName`) and the occasion it's for. */
export type OutfitDetails = { name: string | null; occasion: Occasion | null };

const detailArgs = (details: OutfitDetails) => ({
  ...(details.name !== null && { p_name: details.name }),
  ...(details.occasion !== null && { p_occasion: details.occasion }),
});

/** `score` is the rating shown, kept with the outfit for the Saved list; null when there's none. */
export function saveOutfit(
  garmentIds: readonly string[],
  score: number | null,
  details: OutfitDetails,
  client: Client = supabase,
): Promise<RequestResult> {
  return runRequest(() =>
    client.rpc('save_outfit', { p_garment_ids: [...garmentIds], ...(score !== null && { p_score: score }), ...detailArgs(details) }),
  );
}

/** `update_saved_outfit`'s own refusals (the saved outfit is gone, a piece isn't the caller's) can't succeed on retry. */
const isUpdateRefusal = (error: { message?: string }): boolean => error.message?.startsWith('update_saved_outfit') === true;

/** Replaces a saved outfit's pieces and score, keeping its id and its place in Saved; a null name or occasion keeps the saved one. */
export function updateSavedOutfit(
  id: string,
  garmentIds: readonly string[],
  score: number | null,
  details: OutfitDetails,
  client: Client = supabase,
): Promise<RequestResult> {
  return runRequest(
    () =>
      client.rpc('update_saved_outfit', {
        p_outfit_id: id,
        p_garment_ids: [...garmentIds],
        ...(score !== null && { p_score: score }),
        ...detailArgs(details),
      }),
    undefined,
    isUpdateRefusal,
  );
}
