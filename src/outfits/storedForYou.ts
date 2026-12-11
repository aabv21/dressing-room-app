// The last good `for-you` answer per language, for a cold start, offline, and a spent quota;
// its readers hide the ideas bought since with `unownedIdeas`.
import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import { ownsArchetype } from '../../supabase/functions/_shared/ownership.ts';
import { GARMENT_CATEGORIES, GARMENT_COLORS } from '../closet/catalog';
import type { Locale } from '../i18n';
import { kvGetJson, kvSet } from '../lib/kv';
import type { ForYouCard, ForYouResponse } from './types';

/** The record's kv key: one per user, holding at most one answer per language. */
export function storedForYouKey(userId: string): string {
  return `forYou.ideas.${userId}`;
}

const isString = (value: unknown): value is string => typeof value === 'string';

function isIdea(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.id) &&
    (GARMENT_CATEGORIES as readonly unknown[]).includes(value.category) &&
    Array.isArray(value.colors) &&
    value.colors.every((color) => (GARMENT_COLORS as readonly unknown[]).includes(color)) &&
    typeof value.newOutfits === 'number' &&
    typeof value.combinesWith === 'number' &&
    (value.line === null || isString(value.line)) &&
    (value.lineKey === null || isString(value.lineKey)) &&
    isRecord(value.lineParams) &&
    Object.values(value.lineParams).every(isString) &&
    isString(value.searchQuery)
  );
}

/**
 * An answer this app version can render: the function's answer is checked with it before it's
 * shown or stored, and a stored one again when read (an older shape, a bad write).
 */
export function isForYouResponse(value: unknown): value is ForYouResponse {
  if (!isRecord(value)) return false;
  if (value.kind === 'too_small') return true;
  return value.kind === 'ok' && Array.isArray(value.ideas) && value.ideas.every(isIdea);
}

/** The stored record (language → answer), unvalidated: each answer is checked when read. */
function readRecord(userId: string): Record<string, unknown> {
  return kvGetJson(storedForYouKey(userId), isRecord) ?? {};
}

export function readStoredForYou(userId: string, language: Locale): ForYouResponse | null {
  const record = readRecord(userId);
  const response = language === 'es' ? record.es : record.en;
  return isForYouResponse(response) ? response : null;
}

export function storeForYou(userId: string, language: Locale, response: ForYouResponse): void {
  const record = { ...readRecord(userId), [language]: response };
  kvSet(storedForYouKey(userId), JSON.stringify(record));
}

/** An answer's ideas minus those the closet now owns, by the function's own rule: a stored one may predate a purchase. */
export function unownedIdeas(
  response: ForYouResponse | null,
  garments: Parameters<typeof ownsArchetype>[0],
): ForYouCard[] {
  return response?.kind === 'ok' ? response.ideas.filter((idea) => !ownsArchetype(garments, idea)) : [];
}
