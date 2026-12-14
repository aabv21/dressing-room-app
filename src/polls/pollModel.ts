// What the app reads off a poll: its state, the time left, the totals and when the cleanup removes it
// (docs/app.md#polls-srcpolls). The rules shared with the functions live in `_shared/pollRules.ts`.
import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import { POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, POLL_QUESTIONS, type PollQuestion } from '../../supabase/functions/_shared/pollRules.ts';

export { POLL_QUESTIONS, type PollQuestion };

/** The lengths the create screen offers; the server takes any whole hour up to 72. */
export const POLL_HOURS = [3, 24, 72] as const;
export type PollHours = (typeof POLL_HOURS)[number];
export const DEFAULT_POLL_HOURS: PollHours = 24;
/** `poll_cleanup()` removes a poll, its votes and images this long after it expires. */
export const KEEP_DAYS = 7;

export type Poll = {
  id: string;
  question: PollQuestion;
  optionCount: number;
  expiresAt: string;
  closedAt: string | null;
  createdAt: string;
  /** Votes per option, in option order. */
  counts: number[];
};

export type PollState = 'open' | 'closed' | 'ended';

export function pollState(poll: Pick<Poll, 'expiresAt' | 'closedAt'>, now: number): PollState {
  if (poll.closedAt !== null) return 'closed';
  return Date.parse(poll.expiresAt) <= now ? 'ended' : 'open';
}

/** Null unless open; a last partial minute counts as one. */
export function timeLeft(poll: Pick<Poll, 'expiresAt' | 'closedAt'>, now: number): { hours: number; minutes: number } | null {
  if (pollState(poll, now) !== 'open') return null;
  const minutes = Math.ceil((Date.parse(poll.expiresAt) - now) / 60_000);
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

export function totalVotes(poll: Pick<Poll, 'counts'>): number {
  return poll.counts.reduce((sum, count) => sum + count, 0);
}

/** The positions with the most votes; none before the first vote. */
export function leaders(poll: Pick<Poll, 'counts'>): number[] {
  const top = Math.max(0, ...poll.counts);
  return top === 0 ? [] : poll.counts.flatMap((count, index) => (count === top ? [index + 1] : []));
}

/** The saved outfits a poll can show: those with a piece still in the closet (the create screen and the entry agree). */
export function pollChoices<T extends { garmentIds: readonly string[] }>(saved: readonly T[], inCloset: (garmentId: string) => boolean): T[] {
  return saved.filter((outfit) => outfit.garmentIds.some(inCloset));
}

export function removalAt(poll: Pick<Poll, 'expiresAt'>): string {
  return new Date(Date.parse(poll.expiresAt) + KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

const isQuestion = (value: unknown): value is PollQuestion => POLL_QUESTIONS.some((question) => question === value);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** A `polls` row with `options:poll_options(position, votes)`; null for one this version can't show. */
export function pollFromRow(row: unknown): Poll | null {
  if (!isRecord(row)) return null;
  const { id, question, option_count: optionCount, expires_at: expiresAt, closed_at: closedAt, created_at: createdAt, options } = row;
  if (
    typeof id !== 'string' ||
    !isQuestion(question) ||
    typeof optionCount !== 'number' ||
    !Number.isInteger(optionCount) ||
    optionCount < POLL_MIN_OPTIONS ||
    optionCount > POLL_MAX_OPTIONS ||
    typeof expiresAt !== 'string' ||
    (closedAt !== null && typeof closedAt !== 'string') ||
    typeof createdAt !== 'string' ||
    !Array.isArray(options)
  ) {
    return null;
  }
  const counts = Array.from({ length: optionCount }, () => 0);
  for (const option of options as unknown[]) {
    if (!isRecord(option) || !isCount(option.position) || !isCount(option.votes)) return null;
    if (option.position >= 1 && option.position <= optionCount) counts.splice(option.position - 1, 1, option.votes);
  }
  return { id, question, optionCount, expiresAt, closedAt, createdAt, counts };
}
