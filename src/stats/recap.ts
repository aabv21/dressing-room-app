// The recap of a month or a year, from the garments and wears in memory: what each figure means and
// when it's left out is in docs/app.md#the-recap.
import { isActive } from '../closet/closetSelectors';
import type { Garment } from '../closet/garmentRepository';
import { priceOf } from '../closet/price';
import { localDate } from '../lib/localDate';
import { addDays, daysBetween } from './periods';
import { costPerWearByCurrency, rankByWears } from './statsModel';
import type { WearWithItems } from './wearsRepository';

/** Logged days a period needs before it has a recap. */
export const RECAP_MIN_DAYS = 5;
/** Days without a wear before a piece counts as rediscovered; also how far before the period to read. */
export const QUIET_DAYS = 90;
/** The quiet stretch needs a logged day in each part of this length, or it may be from before the account logged. */
const QUIET_PART_DAYS = 30;
const TOP_PIECES = 3;

export type RecapKind = 'lastMonth' | 'thisMonth' | 'year';
/** Local days, both included; `soFar` when the period hasn't ended. */
export type RecapPeriod = { kind: RecapKind; from: string; to: string; soFar: boolean };

/** The year is the current one in December, and the previous one the rest of the time. */
export function recapPeriod(kind: RecapKind, today: string): RecapPeriod {
  const monthStart = `${today.slice(0, 7)}-01`;
  if (kind === 'thisMonth') return { kind, from: monthStart, to: today, soFar: true };
  if (kind === 'lastMonth') {
    const to = addDays(monthStart, -1);
    return { kind, from: `${to.slice(0, 7)}-01`, to, soFar: false };
  }
  const year = today.slice(0, 4);
  if (today.slice(5, 7) === '12') return { kind, from: `${year}-01-01`, to: today, soFar: true };
  const previous = String(Number(year) - 1);
  return { kind, from: `${previous}-01-01`, to: `${previous}-12-31`, soFar: false };
}

/** Distinct days in `[from, to]` with at least one outfit. */
export function loggedDays(wears: readonly WearWithItems[], from: string, to: string): number {
  return new Set(wears.flatMap(({ wornOn }) => (wornOn >= from && wornOn <= to ? [wornOn] : []))).size;
}

export type Recap = {
  outfits: number;
  days: number;
  /** The most worn pieces, at most three. */
  top: { garment: Garment; count: number }[];
  closet: { worn: number; total: number; pct: number } | null;
  rediscovered: Garment | null;
  /** The best cost per wear to date, one per currency. */
  costs: { currency: string; garment: Garment; costPerWear: number }[];
  /** A year's month (`YYYY-MM`) with the most outfits; always null for a month. */
  bestMonth: { month: string; outfits: number } | null;
};

const localDay = (timestamp: string): string => localDate(new Date(timestamp));

/**
 * Whether the piece was in the closet on some day of the period.
 * NOTE: no donation date is stored, so a donated row edited later counts as there until that edit; upgrade: a `left_at` column, if shares look low.
 */
function wasInCloset(g: Garment, { from, to }: RecapPeriod): boolean {
  return localDay(g.created_at) <= to && (isActive(g) || localDay(g.updated_at) >= from);
}

function closetShare(garments: readonly Garment[], wornIds: ReadonlySet<string>, period: RecapPeriod): Recap['closet'] {
  const worn = garments.filter((g) => wornIds.has(g.id)).length;
  if (worn === 0) return null;
  const total = garments.filter((g) => wornIds.has(g.id) || wasInCloset(g, period)).length;
  const pct = worn === total ? 100 : Math.min(99, Math.max(1, Math.round((worn / total) * 100)));
  return { worn, total, pct };
}

/** Each garment's worn days, oldest first. */
function daysByGarment(wears: readonly WearWithItems[]): Map<string, string[]> {
  const days = new Map<string, Set<string>>();
  for (const { garmentIds, wornOn } of wears) {
    for (const id of garmentIds) days.set(id, (days.get(id) ?? new Set()).add(wornOn));
  }
  return new Map([...days].map(([id, set]) => [id, [...set].sort()]));
}

/**
 * Whether the `QUIET_DAYS` before `day` were logged throughout: days nobody logged say nothing about what
 * was worn, and a new account's first weeks say nothing about the months before them.
 */
function wasLogging(wears: readonly WearWithItems[], day: string): boolean {
  for (let start = QUIET_DAYS; start > 0; start -= QUIET_PART_DAYS) {
    if (loggedDays(wears, addDays(day, -start), addDays(day, QUIET_PART_DAYS - start - 1)) === 0) return false;
  }
  return loggedDays(wears, addDays(day, -QUIET_DAYS), addDays(day, -1)) >= RECAP_MIN_DAYS;
}

/** The piece worn after the longest stretch of at least `QUIET_DAYS` without use, as far as the history shows. */
function rediscoveredPiece(
  garments: readonly Garment[],
  wears: readonly WearWithItems[],
  { from, to }: RecapPeriod,
  historyFrom: string,
): Garment | null {
  const wornDays = daysByGarment(wears);
  let best: { garment: Garment; quiet: number } | null = null;
  for (const g of garments.filter(isActive)) {
    // Before its first known wear, the piece is known to be unused only since it was added and since the history starts.
    const added = localDay(g.created_at);
    let last = addDays(added > historyFrom ? added : historyFrom, -1);
    for (const day of wornDays.get(g.id) ?? []) {
      const quiet = daysBetween(last, day);
      if (day >= from && day <= to && quiet > Math.max(QUIET_DAYS, best?.quiet ?? 0) && wasLogging(wears, day)) {
        best = { garment: g, quiet };
      }
      last = day;
    }
  }
  return best?.garment ?? null;
}

/** Null on a tie, and with outfits in a single month: there's nothing to be the busiest of. */
function busiestMonth(inPeriod: readonly WearWithItems[]): Recap['bestMonth'] {
  const counts = new Map<string, number>();
  for (const { wornOn } of inPeriod) {
    const month = wornOn.slice(0, 7);
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  const [first, second] = [...counts].sort((a, b) => b[1] - a[1]);
  if (first === undefined || second === undefined || first[1] === second[1]) return null;
  return { month: first[0], outfits: first[1] };
}

/** `wears` may start before the period (`historyFrom` is the first day they cover); only `rediscovered` looks there. */
export function recap(
  garments: readonly Garment[],
  wears: readonly WearWithItems[],
  period: RecapPeriod,
  historyFrom: string,
): Recap {
  const { from, to } = period;
  const inPeriod = wears.filter(({ wornOn }) => wornOn >= from && wornOn <= to);
  const wornIds = new Set(inPeriod.flatMap(({ garmentIds }) => garmentIds));
  const paidFor = garments.filter((g) => wornIds.has(g.id) && (priceOf(g)?.price ?? 0) > 0);
  return {
    outfits: inPeriod.length,
    days: loggedDays(inPeriod, from, to),
    top: rankByWears(garments, inPeriod, TOP_PIECES).filter(({ count }) => count > 1),
    closet: closetShare(garments, wornIds, period),
    rediscovered: rediscoveredPiece(garments, wears, period, historyFrom),
    costs: costPerWearByCurrency(paidFor).flatMap(({ currency, best }) => (best === null ? [] : [{ currency, ...best }])),
    bestMonth: busiestMonth(inPeriod),
  };
}
