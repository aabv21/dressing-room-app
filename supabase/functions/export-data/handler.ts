// Everything the caller owns as one JSON document (docs/database.md, "Account deletion and data
// export"). Logs carry only an outcome word.

// NOTE: local exports' signed URLs use the internal gateway `SUPABASE_URL`; upgrade: a public-URL function secret.

import type { SupabaseEnv } from '../_shared/env.ts';
import { isRecord, UUID } from '../_shared/guards.ts';
import { callerOf, reply } from '../_shared/http.ts';
import { PHOTO_KINDS, photoPath, signedUrls, wearPhotoPath, wishlistPhotoPath } from '../_shared/photoStore.ts';
import { restJson, restRows, userHeaders } from '../_shared/rest.ts';

export type ExportDataDeps = { env: SupabaseEnv; fetch: typeof fetch; now?: () => number };

type Row = Record<string, unknown>;

export type ExportPhoto = { garmentId: string; full: string | null; thumb: string | null };

export type ExportWearPhoto = { wearId: string; full: string | null; thumb: string | null };

export type ExportWishlistPhoto = { itemId: string; full: string | null; thumb: string | null };

export type DataExport = {
  exportedAt: string;
  profile: Row | null;
  garments: Row[];
  /** Each outfit row with `items: [{ garment_id }]`. */
  outfits: Row[];
  wears: Row[];
  /** The combinations the user asked Today not to suggest again. */
  dismissedOutfits: Row[];
  /** One planned outfit per day (`garment_ids` may name a garment deleted since). */
  plannedOutfits: Row[];
  /** Saved trips with the plan's snapshot (`result`). */
  savedTrips: Row[];
  /** Each phone's notification choices, without its push token. */
  pushPreferences: Row[];
  photos: ExportPhoto[];
  /** Each diary outfit photo, by its wear. */
  wearPhotos: ExportWearPhoto[];
  /** Pieces saved from "Should I buy it?", with the check's last result. */
  wishlistItems: Row[];
  wishlistPhotos: ExportWishlistPhoto[];
  /** Every challenge the user started, open or closed. */
  challenges: Row[];
  /** The user's polls with each option's count; never the link's token hash, nor the images. */
  polls: Row[];
  /** The household the user is in, by id alone: the other members' names and pieces are theirs. */
  householdId: string | null;
};

// The app downloads every photo into its export file at once, so a link only has to outlive that;
// one leaked from a JSON-only export dies within the hour.
export const SIGNED_URL_TTL_S = 60 * 60;
// Every polls column the owner may read (the token hash has no grant), and the counts.
const POLL_COLUMNS = 'id,user_id,question,option_count,expires_at,closed_at,created_at,options:poll_options(position,votes)';
// Every push_tokens column but the token, which is a delivery address, not the user's data.
const PUSH_PREFERENCE_COLUMNS = 'user_id,platform,review_ready,weekly,last_review_push_at,updated_at';

/** PostgREST's `max_rows` (1000 here); paging by rows received still reads all under a smaller hosted cap. */
export const PAGE = 1000;

/** Every row of `table` the caller can read, `user_id = caller` and in a stable `order`, page by page. */
async function readAll(
  env: SupabaseEnv,
  fetchFn: typeof fetch,
  auth: string,
  userId: string,
  table: string,
  select: string,
  order: string,
): Promise<Row[]> {
  const rows: Row[] = [];
  const base = `${env.supabaseUrl}/rest/v1/${table}?select=${encodeURIComponent(select)}&user_id=eq.${userId}&order=${order}`;
  for (let offset = 0; ; ) {
    const page = await restRows(fetchFn, `${base}&limit=${String(PAGE)}&offset=${String(offset)}`, userHeaders(env, auth));
    if (page.length === 0) return rows;
    for (const row of page) {
      // RLS already scopes every read to the caller; this keeps a policy mistake out of the file.
      if (isRecord(row) && row.user_id === userId) rows.push(row);
    }
    offset += page.length;
  }
}

/** `household_overview()` with the caller's token: only its id, null outside a household; a failure throws. */
async function householdIdOf(env: SupabaseEnv, fetchFn: typeof fetch, auth: string): Promise<string | null> {
  const overview = await restJson(fetchFn, `${env.supabaseUrl}/rest/v1/rpc/household_overview`, {
    method: 'POST',
    headers: { ...userHeaders(env, auth), 'content-type': 'application/json' },
    body: '{}',
  });
  return isRecord(overview) && typeof overview.id === 'string' && UUID.test(overview.id) ? overview.id : null;
}

/** A garment row without `lent_to`: the household member who has it is someone else's account, not the user's data. */
function withoutBorrower(row: Row): Row {
  return Object.fromEntries(Object.entries(row).filter(([column]) => column !== 'lent_to'));
}

const uuidsOf = (rows: readonly Row[]): string[] =>
  rows.flatMap((row) => (typeof row.id === 'string' && UUID.test(row.id) ? [row.id] : []));

/** One batch of signatures: the garments' photos, the outfit photos of the wears that have one, the wishlist's. */
async function photosOf(
  env: SupabaseEnv,
  fetchFn: typeof fetch,
  userId: string,
  garments: readonly Row[],
  wears: readonly Row[],
  wishlist: readonly Row[],
): Promise<{ photos: ExportPhoto[]; wearPhotos: ExportWearPhoto[]; wishlistPhotos: ExportWishlistPhoto[] }> {
  const garmentIds = uuidsOf(garments);
  const wearIds = uuidsOf(wears.filter((wear) => typeof wear.photo_updated_at === 'string'));
  const itemIds = uuidsOf(wishlist);
  const paths = [
    ...garmentIds.flatMap((id) => PHOTO_KINDS.map((kind) => photoPath(userId, id, kind))),
    ...wearIds.flatMap((id) => PHOTO_KINDS.map((kind) => wearPhotoPath(userId, id, kind))),
    ...itemIds.flatMap((id) => PHOTO_KINDS.map((kind) => wishlistPhotoPath(userId, id, kind))),
  ];
  const urls = await signedUrls(env, fetchFn, paths, SIGNED_URL_TTL_S);
  const photos = garmentIds.flatMap((garmentId) => {
    const full = urls.get(photoPath(userId, garmentId, 'full')) ?? null;
    const thumb = urls.get(photoPath(userId, garmentId, 'thumb')) ?? null;
    return full === null && thumb === null ? [] : [{ garmentId, full, thumb }];
  });
  const wearPhotos = wearIds.flatMap((wearId) => {
    const full = urls.get(wearPhotoPath(userId, wearId, 'full')) ?? null;
    const thumb = urls.get(wearPhotoPath(userId, wearId, 'thumb')) ?? null;
    return full === null && thumb === null ? [] : [{ wearId, full, thumb }];
  });
  const wishlistPhotos = itemIds.flatMap((itemId) => {
    const full = urls.get(wishlistPhotoPath(userId, itemId, 'full')) ?? null;
    const thumb = urls.get(wishlistPhotoPath(userId, itemId, 'thumb')) ?? null;
    return full === null && thumb === null ? [] : [{ itemId, full, thumb }];
  });
  return { photos, wearPhotos, wishlistPhotos };
}

export async function handleExportData(request: Request, deps: ExportDataDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  if (request.method !== 'POST') return reply('invalid', 405, { error: 'method_not_allowed' });
  const caller = callerOf(request);
  if (caller === null) return reply('invalid', 401, { error: 'unauthorized' });
  const { auth, userId } = caller;

  const { env, fetch: fetchFn } = deps;
  try {
    const [profiles, garments, outfits, wears, dismissedOutfits, plannedOutfits, savedTrips, pushPreferences, wishlistItems, challenges, polls, householdId] = await Promise.all([
      readAll(env, fetchFn, auth, userId, 'profiles', '*', 'user_id'),
      readAll(env, fetchFn, auth, userId, 'garments', '*', 'created_at,id'),
      readAll(env, fetchFn, auth, userId, 'outfits', '*,items:outfit_items(garment_id)', 'created_at,id'),
      readAll(env, fetchFn, auth, userId, 'wears', '*', 'worn_on,created_at,id'),
      readAll(env, fetchFn, auth, userId, 'dismissed_outfits', '*', 'created_at,outfit_key'),
      readAll(env, fetchFn, auth, userId, 'planned_outfits', '*', 'planned_on,id'),
      readAll(env, fetchFn, auth, userId, 'saved_trips', '*', 'created_at,id'),
      readAll(env, fetchFn, auth, userId, 'push_tokens', PUSH_PREFERENCE_COLUMNS, 'updated_at,platform'),
      readAll(env, fetchFn, auth, userId, 'wishlist_items', '*', 'created_at,id'),
      readAll(env, fetchFn, auth, userId, 'challenges', '*', 'created_at,id'),
      readAll(env, fetchFn, auth, userId, 'polls', POLL_COLUMNS, 'created_at,id'),
      householdIdOf(env, fetchFn, auth),
    ]);
    const { photos, wearPhotos, wishlistPhotos } = await photosOf(env, fetchFn, userId, garments, wears, wishlistItems);
    const body: DataExport = {
      exportedAt: new Date(now()).toISOString(),
      profile: profiles[0] ?? null,
      garments: garments.map(withoutBorrower),
      outfits,
      wears,
      dismissedOutfits,
      plannedOutfits,
      savedTrips,
      pushPreferences,
      photos,
      wearPhotos,
      wishlistItems,
      wishlistPhotos,
      challenges,
      polls,
      householdId,
    };
    return reply('exported', 200, body);
  } catch {
    return reply('error', 500, { error: 'internal' });
  }
}
