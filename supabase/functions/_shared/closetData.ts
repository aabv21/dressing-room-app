// The caller's profile, garments and dismissed outfits, read with the caller's token so RLS applies, each
// query naming the caller too (RLS also shows a household member's shared garments: docs/red-team.md#household-mode),
// and checked field by field so only known enum values reach a model.

import {
  AGE_GROUPS,
  type AgeGroup,
  BODY_TYPES,
  type BodyType,
  type ClothingType,
  GARMENT_CATEGORIES,
  GARMENT_COLORS,
  GARMENT_FITS,
  GARMENT_PATTERNS,
  SEASONS,
  type Style,
  STYLES,
} from './catalog.ts';
import { COLOR_SEASONS, type ColorSeason } from './colorSeasons.ts';
import type { SupabaseEnv } from './env.ts';
import { isIsoDate, isRecord, numberOrNull, oneOf, stringOrNull, strings, UUID } from './guards.ts';
import { userIdFromJwt } from './http.ts';
import type { GarmentStatus, RuleGarment } from './outfitRules.ts';
import { restRows, UpstreamError, userHeaders } from './rest.ts';

type FetchFn = typeof fetch;

// --- Profile -----------------------------------------------------------------------------------

/** The profile columns the outfit functions read; never measurements other than the height. */
export type ProfileRow = {
  clothing_type: ClothingType | null;
  body_type: BodyType | null;
  height_cm: number | null;
  age_group: AgeGroup | null;
  styles: Style[];
  city_name: string | null;
  city_lat: number | null;
  city_lon: number | null;
  /** The color palette's season, which only the Claude requests read (docs/ai.md#the-color-season). */
  color_season: ColorSeason | null;
  updated_at: string | null;
};

export const PROFILE_COLUMNS =
  'clothing_type,body_type,height_cm,age_group,styles,city_name,city_lat,city_lon,color_season,updated_at';

/**
 * The profile fields an outfit result depends on, for the cache keys: not `updated_at` (a language
 * toggle would throw away results and spend quota), the city name (it only labels the weather) nor the
 * color season (Jev's score never reads it; For you adds it to its own key).
 */
export function profileIdentity(profile: ProfileRow | null): string {
  if (profile === null) return 'null';
  return JSON.stringify([
    profile.clothing_type,
    profile.body_type,
    profile.height_cm,
    profile.age_group,
    [...profile.styles].sort(),
    profile.city_lat,
    profile.city_lon,
  ]);
}

// Postgres already checks these enums; re-checking them here means only enum members, never free
// text, can reach the Jev and Claude requests built from the profile.
export function profileFrom(row: Record<string, unknown>): ProfileRow {
  return {
    clothing_type: oneOf(['feminine', 'masculine', 'everything'], row.clothing_type),
    body_type: oneOf(BODY_TYPES, row.body_type),
    height_cm: numberOrNull(row.height_cm),
    age_group: oneOf(AGE_GROUPS, row.age_group),
    styles: strings(row.styles).flatMap((style) => oneOf(STYLES, style) ?? []),
    city_name: stringOrNull(row.city_name),
    city_lat: numberOrNull(row.city_lat),
    city_lon: numberOrNull(row.city_lon),
    color_season: oneOf(COLOR_SEASONS, row.color_season),
    updated_at: stringOrNull(row.updated_at),
  };
}

/** Null when the row doesn't exist. */
export async function loadProfile(env: SupabaseEnv, fetchFn: FetchFn, auth: string): Promise<ProfileRow | null> {
  const userId = userIdFromJwt(auth);
  if (userId === null) return null;
  const rows = await restRows(
    fetchFn,
    `${env.supabaseUrl}/rest/v1/profiles?select=${PROFILE_COLUMNS}&user_id=eq.${userId}`,
    userHeaders(env, auth),
  );
  const [row] = rows;
  return isRecord(row) ? profileFrom(row) : null;
}

// --- Garments ----------------------------------------------------------------------------------

export const GARMENT_COLUMNS =
  'id,category,colors,pattern,formality,seasons,warmth,fit,status,last_worn_at,wear_count,suggest,updated_at,pinned_on';
const GARMENT_STATUSES = ['available', 'laundry', 'lent', 'donated'] as const satisfies readonly GarmentStatus[];

/** `pinned_on`, read as a plain `YYYY-MM-DD` the way the lucky-list cache key and request dates are compared. */
const pinnedOnOf = (value: unknown): string | null => (isIsoDate(value) ? value : null);

export function garmentFrom(row: unknown): RuleGarment {
  if (!isRecord(row) || typeof row.id !== 'string' || typeof row.updated_at !== 'string') {
    throw new UpstreamError('garments: unexpected row');
  }
  const status = oneOf(GARMENT_STATUSES, row.status);
  if (status === null) throw new UpstreamError('garments: unexpected status');
  return {
    id: row.id.toLowerCase(),
    category: oneOf(GARMENT_CATEGORIES, row.category),
    colors: strings(row.colors).flatMap((color) => oneOf(GARMENT_COLORS, color) ?? []),
    pattern: oneOf(GARMENT_PATTERNS, row.pattern),
    formality: numberOrNull(row.formality),
    seasons: strings(row.seasons).flatMap((season) => oneOf(SEASONS, season) ?? []),
    warmth: numberOrNull(row.warmth),
    fit: oneOf(GARMENT_FITS, row.fit),
    status,
    last_worn_at: stringOrNull(row.last_worn_at),
    wear_count: typeof row.wear_count === 'number' && Number.isInteger(row.wear_count) && row.wear_count > 0 ? row.wear_count : 0,
    // Only an explicit false opts out: the column is `not null default true`.
    suggest: row.suggest !== false,
    updated_at: row.updated_at,
    pinned_on: pinnedOnOf(row.pinned_on),
  };
}

/** The caller's own garments (only `ids` when given); a foreign, shared or deleted id drops out silently. */
export async function loadGarments(
  env: SupabaseEnv,
  fetchFn: FetchFn,
  auth: string,
  ids?: readonly string[],
): Promise<RuleGarment[]> {
  if (ids?.some((id) => !UUID.test(id))) throw new UpstreamError('garments: invalid id');
  const userId = userIdFromJwt(auth);
  if (userId === null) throw new UpstreamError('garments: no caller');
  const filter = ids === undefined ? '' : `&id=in.(${ids.join(',')})`;
  const rows = await restRows(
    fetchFn,
    `${env.supabaseUrl}/rest/v1/garments?select=${GARMENT_COLUMNS}${filter}&user_id=eq.${userId}&order=id`,
    userHeaders(env, auth),
  );
  return rows.map(garmentFrom);
}

/** PostgREST's `max_rows` (1000 here); paging by the rows received reads all under a smaller hosted cap too. */
export const DISMISSED_PAGE = 1000;

/**
 * The caller's dismissed outfit keys (sorted garment ids joined by commas), read under RLS page by
 * page until an empty one, as export-data reads its tables; a failed page throws.
 */
export async function loadDismissed(env: SupabaseEnv, fetchFn: FetchFn, auth: string): Promise<Set<string>> {
  const userId = userIdFromJwt(auth);
  if (userId === null) throw new UpstreamError('dismissed: no caller');
  const keys = new Set<string>();
  const base = `${env.supabaseUrl}/rest/v1/dismissed_outfits?select=outfit_key&user_id=eq.${userId}&order=outfit_key&limit=${String(DISMISSED_PAGE)}`;
  for (let offset = 0; ; ) {
    const page = await restRows(fetchFn, `${base}&offset=${String(offset)}`, userHeaders(env, auth));
    if (page.length === 0) return keys;
    for (const row of page) {
      if (isRecord(row) && typeof row.outfit_key === 'string') keys.add(row.outfit_key);
    }
    offset += page.length;
  }
}
