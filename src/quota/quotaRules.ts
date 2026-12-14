// When an entry point's quota line shows, and how a reset instant reads (docs/app.md#quota-srcquota).
import type { Locale } from '../i18n';
import type { Database } from '../lib/database.types';

/** The AI kinds Profile's "Daily AI uses" lists; a poll isn't one, and its screen says when they're spent. */
export type QuotaKind = Exclude<Database['public']['Enums']['quota_kind'], 'poll'>;

/** `resetsAt`: null when the counter resets at the user's local midnight. */
export type QuotaCount = { used: number; limit: number; resetsAt: string | null };

/** The kinds the server answered for; one it doesn't meter (or this app doesn't know) is absent. */
export type QuotaStatus = ReadonlyMap<QuotaKind, QuotaCount>;

/** Every kind the app knows, in the order Profile lists them. */
export const QUOTA_KINDS: readonly QuotaKind[] = ['lucky', 'rating', 'stylist', 'buy_check', 'trip', 'for_you', 'extraction', 'detection', 'link_import', 'resale_draft'];

/** At or under this many left, an entry point says so. */
export const LOW_QUOTA = 3;

/** Clamped at 0: the owner may lower a limit under a day's count. */
export function quotaLeft(count: QuotaCount): number {
  return Math.max(0, count.limit - count.used);
}

/** Only for a kind with more than `LOW_QUOTA` a day: a 1-a-day kind is spent daily, and its screen says so. */
export function showQuotaLine(count: QuotaCount): boolean {
  return count.limit > LOW_QUOTA && quotaLeft(count) <= LOW_QUOTA;
}

/** `iso` in the phone's time zone (or `timeZone`), as an hour and minutes. */
export function formatResetTime(iso: string, locale: Locale, timeZone?: string): string {
  return new Date(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', ...(timeZone === undefined ? {} : { timeZone }) });
}
