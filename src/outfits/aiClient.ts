// Maps the outfit functions' errors to `AiError` (docs/api.md#how-the-app-maps-errors). An answer of a
// shape this app version doesn't know is `unknown` too, so nothing unchecked is rendered or stored.

import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js';

import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import { type Occasion, SLOTS } from '../closet/catalog';
import type { Locale } from '../i18n';
import type { Database } from '../lib/database.types';
import { supabase } from '../lib/supabase';
import type { QuotaKind } from '../quota/quotaClient';
import { noteQuotaUse } from '../quota/quotaStore';
import { isForYouResponse } from './storedForYou';
import { isLuckyResponse } from './storedLucky';
import type { ForYouResponse, LuckyResponse, RatingResult } from './types';

type Client = SupabaseClient<Database>;

export type AiError = 'network' | 'over_quota' | 'unavailable' | 'incomplete' | 'not_found' | 'unknown';

export type AiOutcome<T> = { ok: true; result: T } | { ok: false; error: AiError };

const STATUS_TO_ERROR: ReadonlyMap<number, AiError> = new Map([
  [404, 'not_found'],
  [422, 'incomplete'],
  [429, 'over_quota'],
  [503, 'unavailable'],
]);

/** The HTTP status a function answered; read off the context, since Expo's fetch answers its own `FetchResponse`, not a `Response`. */
function statusOf(context: unknown): number | undefined {
  const status = isRecord(context) ? context.status : undefined;
  return typeof status === 'number' ? status : undefined;
}

function errorFrom(error: unknown): AiError {
  if (error instanceof FunctionsHttpError) {
    const status = statusOf(error.context);
    return (status !== undefined ? STATUS_TO_ERROR.get(status) : undefined) ?? 'unknown';
  }
  if (error instanceof FunctionsFetchError || error instanceof TypeError) {
    return 'network';
  }
  return 'unknown';
}

const RATING_LABELS: readonly unknown[] = ['great', 'good', 'fair', 'poor'] satisfies RatingResult['label'][];

function isReason(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.key === 'string' &&
    (value.tone === 'good' || value.tone === 'warn') &&
    (value.params === undefined || (isRecord(value.params) && Object.values(value.params).every((param) => typeof param === 'string')))
  );
}

function isSwap(value: unknown): boolean {
  return (
    value === null ||
    (isRecord(value) && typeof value.fromId === 'string' && typeof value.toId === 'string' && typeof value.score === 'number')
  );
}

/** A rating this app version can render. */
export function isRatingResult(value: unknown): value is RatingResult {
  return (
    isRecord(value) &&
    typeof value.score === 'number' &&
    RATING_LABELS.includes(value.label) &&
    (value.confidence === null || typeof value.confidence === 'number') &&
    typeof value.estimated === 'boolean' &&
    Array.isArray(value.reasons) &&
    value.reasons.every(isReason) &&
    (value.weakestSlot === null || (SLOTS as readonly unknown[]).includes(value.weakestSlot)) &&
    isSwap(value.swap) &&
    typeof value.noBetterSwap === 'boolean'
  );
}

type FunctionName =
  | 'rate-outfit'
  | 'lucky-list'
  | 'for-you'
  | 'trip-plan'
  | 'buy-check'
  | 'stylist'
  | 'import-link'
  | 'resale-draft'
  | 'detect-garments';

/** The quota each function spends on a cache miss. */
const FUNCTION_QUOTA: ReadonlyMap<FunctionName, QuotaKind> = new Map([
  ['rate-outfit', 'rating'],
  ['lucky-list', 'lucky'],
  ['for-you', 'for_you'],
  ['trip-plan', 'trip'],
  ['buy-check', 'buy_check'],
  ['stylist', 'stylist'],
  ['import-link', 'link_import'],
  ['resale-draft', 'resale_draft'],
  ['detect-garments', 'detection'],
]);

/** Any answer may have spent a use; a call that never reached the server didn't. */
function settled<T>(name: FunctionName, outcome: AiOutcome<T>): AiOutcome<T> {
  const kind = FUNCTION_QUOTA.get(name);
  if (kind !== undefined && (outcome.ok || outcome.error !== 'network')) {
    noteQuotaUse(kind, !outcome.ok && outcome.error === 'over_quota');
  }
  return outcome;
}

/** One function call, its answer checked with `guard`; `trip-plan`, `buy-check`, `stylist`, `import-link`, `resale-draft` and `detect-garments` share it. */
export async function invoke<T>(
  name: FunctionName,
  body: Record<string, unknown>,
  guard: (value: unknown) => value is T,
  client: Client,
): Promise<AiOutcome<T>> {
  try {
    const response = await client.functions.invoke<unknown>(name, { body });
    if (response.error !== null) return settled(name, { ok: false, error: errorFrom(response.error) });
    return settled(name, guard(response.data) ? { ok: true, result: response.data } : { ok: false, error: 'unknown' });
  } catch (error) {
    return settled(name, { ok: false, error: errorFrom(error) });
  }
}

export function rateOutfit(
  input: { garmentIds: readonly string[]; occasion: Occasion | null; date: string },
  client: Client = supabase,
): Promise<AiOutcome<RatingResult>> {
  return invoke(
    'rate-outfit',
    { garment_ids: input.garmentIds, occasion: input.occasion, date: input.date },
    isRatingResult,
    client,
  );
}

export function fetchLuckyList(
  input: { occasion: Occasion | null; date: string },
  client: Client = supabase,
): Promise<AiOutcome<LuckyResponse>> {
  return invoke('lucky-list', { occasion: input.occasion, date: input.date }, isLuckyResponse, client);
}

/** For you's ideas, with the lines and store-search words in `language` (the app's current locale). */
export function fetchForYou(input: { language: Locale; date: string }, client: Client = supabase): Promise<AiOutcome<ForYouResponse>> {
  return invoke('for-you', { language: input.language, date: input.date }, isForYouResponse, client);
}
