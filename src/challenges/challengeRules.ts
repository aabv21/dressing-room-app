// Every challenge rule, shared by the Stats tile and the challenge screen so they never disagree
// (docs/app.md#challenges-srcchallenges). Pure: garments and wears in memory, local `YYYY-MM-DD` days.
import { slotOf } from '../closet/catalog';
import { COUNTED_COLORS, leftClosetOn } from '../closet/closetSelectors';
import type { Garment } from '../closet/garmentRepository';
import { localDate } from '../lib/localDate';
import { outfitIdentity } from '../outfits/outfitIdentity';
import { addDays, daysBetween, endOfMonth, endOfWeek } from '../stats/periods';
import { loggedDays, QUIET_DAYS } from '../stats/recap';
import { activeGarments, wasUnusedOn, wornShare } from '../stats/statsModel';
import type { WearWithItems } from '../stats/wearsRepository';
import { MAX_SPAN_DAYS, type Challenge, type ChallengeKind } from './challengeKinds';

export { MAX_SPAN_DAYS };

export type ChallengeWindow = { startsOn: string; endsOn: string };

export type ChallengeState = 'scheduled' | 'running' | 'paused' | 'completed' | 'ended';

/** An outfit scored at least this is top-rated: the rating's "great" band. */
export const TOP_RATED_SCORE = 85;
/** The longest window the picker offers, both ends included. */
export const MAX_PICK_DAYS = 92;
/** How far ahead a custom window may start. */
export const MAX_START_AHEAD_DAYS = 30;
/** How long a closed challenge's summary stays before the picker comes back. */
export const RECENT_DAYS = 14;
/** How far before its start top-rated looks for a score: with the span and the summary, Stats' loaded year. */
export const TOP_RATED_LOOKBACK_DAYS = 169;

/** The kinds counted from wears alone; the rest read today's closet, so after the end they can't complete. */
const WEAR_ONLY_KINDS: ReadonlySet<ChallengeKind> = new Set(['log_days', 'rewear_forgotten', 'distinct_outfits', 'top_rated_again']);

export const completesAfterEnd = (kind: ChallengeKind): boolean => WEAR_ONLY_KINDS.has(kind);

const localDay = (timestamp: string): string => localDate(new Date(timestamp));

export function challengeState(ch: Challenge, today: string): ChallengeState {
  if (ch.completedAt !== null) return 'completed';
  if (ch.endedAt !== null) return 'ended';
  if (ch.pausedAt !== null) return addDays(ch.startsOn, MAX_SPAN_DAYS) < today ? 'ended' : 'paused';
  if (today < ch.startsOn) return 'scheduled';
  return today > ch.endsOn ? 'ended' : 'running';
}

/** The local day a challenge closed: completed, ended by the user, or past its end (or its pause's cap). */
function closedOn(ch: Challenge, today: string): string | null {
  if (ch.completedAt !== null) return localDay(ch.completedAt);
  if (ch.endedAt !== null) return localDay(ch.endedAt);
  if (challengeState(ch, today) !== 'ended') return null;
  return ch.pausedAt === null ? ch.endsOn : addDays(ch.startsOn, MAX_SPAN_DAYS);
}

/** The challenge to show: an open one, or a closed one for `RECENT_DAYS` after it closed. */
export function shownChallenge(ch: Challenge | null, today: string): Challenge | null {
  if (ch === null) return null;
  const closed = closedOn(ch, today);
  return closed === null || daysBetween(closed, today) <= RECENT_DAYS ? ch : null;
}

/** Pieces owned for `QUIET_DAYS` before `startsOn` and not worn in those days. */
function forgottenAt(startsOn: string, garments: readonly Garment[], wears: readonly WearWithItems[]): Set<string> {
  const quietFrom = addDays(startsOn, -QUIET_DAYS);
  const wornLately = new Set(wears.flatMap(({ wornOn, garmentIds }) => (wornOn >= quietFrom && wornOn < startsOn ? garmentIds : [])));
  return new Set(garments.filter((g) => localDay(g.created_at) <= quietFrom && !wornLately.has(g.id)).map((g) => g.id));
}

/** Each combination's first day with a top-rated score, from `TOP_RATED_LOOKBACK_DAYS` before `startsOn`. */
function firstTopRatedDays(wears: readonly WearWithItems[], startsOn: string): Map<string, string> {
  const from = addDays(startsOn, -TOP_RATED_LOOKBACK_DAYS);
  const first = new Map<string, string>();
  for (const { garmentIds, wornOn, score } of wears) {
    if (score === null || score < TOP_RATED_SCORE || garmentIds.length === 0 || wornOn < from) continue;
    const identity = outfitIdentity(garmentIds);
    const known = first.get(identity);
    if (known === undefined || wornOn < known) first.set(identity, wornOn);
  }
  return first;
}

const isShoe = (g: Garment): boolean => g.category !== null && slotOf(g.category) === 'shoes';

const colorsOf = (garments: readonly Garment[]): Set<string> => new Set(garments.flatMap((g) => g.colors.slice(0, COUNTED_COLORS)));

/** What the challenge has reached by `today`: a count, or a percent for `closet_share` (docs/app.md lists each rule). */
export function challengeProgress(
  ch: Pick<Challenge, 'kind' | 'startsOn' | 'endsOn'>,
  garments: readonly Garment[],
  wears: readonly WearWithItems[],
  today: string,
): number {
  const to = ch.endsOn < today ? ch.endsOn : today;
  const inWindow = wears.filter(({ wornOn }) => wornOn >= ch.startsOn && wornOn <= to);
  const byId = new Map(garments.map((g) => [g.id, g]));
  const worn = (): Garment[] => {
    const ids = new Set(inWindow.flatMap(({ garmentIds }) => garmentIds));
    return [...ids].flatMap((id) => byId.get(id) ?? []);
  };
  switch (ch.kind) {
    case 'log_days':
      return loggedDays(wears, ch.startsOn, to);
    case 'rewear_forgotten': {
      const forgotten = forgottenAt(ch.startsOn, garments, wears);
      return worn().filter((g) => forgotten.has(g.id)).length;
    }
    case 'distinct_outfits':
      return new Set(inWindow.flatMap(({ garmentIds }) => (garmentIds.length === 0 ? [] : [outfitIdentity(garmentIds)]))).size;
    case 'every_shoe':
      return worn().filter(isShoe).length;
    case 'top_rated_again': {
      const firstTop = firstTopRatedDays(wears, ch.startsOn);
      const again = new Set<string>();
      for (const { garmentIds, wornOn } of inWindow) {
        if (garmentIds.length === 0) continue;
        const identity = outfitIdentity(garmentIds);
        const first = firstTop.get(identity);
        if (first !== undefined && first < wornOn) again.add(identity);
      }
      return again.size;
    }
    case 'let_go':
      return garments.filter((g) => {
        const left = leftClosetOn(g);
        return left !== null && left >= ch.startsOn && left <= to && wasUnusedOn(g, left);
      }).length;
    case 'color_variety':
      return colorsOf(worn()).size;
    case 'closet_share':
      return wornShare(garments, inWindow);
  }
}

export type TargetBounds = { min: number; max: number; step: number; suggested: number };

export type Unavailable = { unavailable: 'noForgotten' | 'fewShoes' | 'noTopRated' | 'noUnused' | 'emptyCloset' | 'fewColors' };

export function clampTarget(target: number, { min, max, step }: TargetBounds): number {
  const snapped = min + Math.round((target - min) / step) * step;
  return Math.min(max, Math.max(min, snapped));
}

function bounds(min: number, max: number, suggested: number, step = 1): TargetBounds {
  return { min, max, step, suggested: clampTarget(suggested, { min, max, step, suggested }) };
}

/** What the picker allows for `kind` over `window`, from the closet as it is; unavailable when the closet can't make it. */
export function targetBounds(
  kind: ChallengeKind,
  window: ChallengeWindow,
  garments: readonly Garment[],
  wears: readonly WearWithItems[],
): TargetBounds | Unavailable {
  const days = windowDays(window);
  const half = Math.ceil(days / 2);
  const active = activeGarments(garments);
  switch (kind) {
    case 'log_days':
      return bounds(1, Math.min(days, MAX_PICK_DAYS), half);
    case 'distinct_outfits':
      return bounds(2, 60, half);
    case 'rewear_forgotten': {
      const forgotten = forgottenAt(window.startsOn, garments, wears);
      const eligible = active.filter((g) => forgotten.has(g.id)).length;
      return eligible === 0 ? { unavailable: 'noForgotten' } : bounds(1, Math.min(30, eligible), 5);
    }
    case 'every_shoe': {
      const shoes = active.filter(isShoe).length;
      return shoes < 2 ? { unavailable: 'fewShoes' } : bounds(2, Math.min(30, shoes), shoes);
    }
    case 'top_rated_again': {
      const before = [...firstTopRatedDays(wears, window.startsOn).values()].filter((day) => day < window.startsOn).length;
      return before === 0 ? { unavailable: 'noTopRated' } : bounds(1, Math.min(10, before), 2);
    }
    case 'let_go': {
      const unused = active.filter((g) => wasUnusedOn(g, window.startsOn)).length;
      return unused === 0 ? { unavailable: 'noUnused' } : bounds(1, Math.min(20, unused), 3);
    }
    case 'color_variety': {
      const colors = colorsOf(active).size;
      return colors < 2 ? { unavailable: 'fewColors' } : bounds(2, Math.min(20, colors), 5);
    }
    case 'closet_share':
      return active.length === 0 ? { unavailable: 'emptyCloset' } : bounds(10, 100, 30, 10);
  }
}

export type WindowChoice = 'week' | 'month' | 'custom';

/** "This week" ends on the coming Sunday and "This month" on its last day; both start today. */
export function windowFor(choice: 'week' | 'month', today: string): ChallengeWindow {
  return { startsOn: today, endsOn: choice === 'week' ? endOfWeek(today) : endOfMonth(today) };
}

/** Days in the window, both ends included. */
export function windowDays({ startsOn, endsOn }: ChallengeWindow): number {
  return daysBetween(startsOn, endsOn) + 1;
}

/** The end after resuming `today`: later by the whole days it rested, never past `MAX_SPAN_DAYS` after the start. */
export function resumedEnd(ch: Challenge, today: string): string {
  if (ch.pausedAt === null) return ch.endsOn;
  const moved = addDays(ch.endsOn, Math.max(0, daysBetween(localDay(ch.pausedAt), today)));
  const cap = addDays(ch.startsOn, MAX_SPAN_DAYS);
  return moved > cap ? cap : moved;
}

/** Days left, today included: 1 on the last day. */
export function daysLeft(ch: Pick<Challenge, 'endsOn'>, today: string): number {
  return daysBetween(today, ch.endsOn) + 1;
}
