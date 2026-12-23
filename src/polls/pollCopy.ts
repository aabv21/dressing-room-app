// How a poll reads in the app: its state line, its votes and each option's share.
import { pluralKey, type useI18n } from '../i18n';
import { pollState, timeLeft, type Poll } from './pollModel';

type Translate = ReturnType<typeof useI18n>['t'];

/** "Open · 5 h 20 min left", "Ended" or "Closed early". */
export function pollStateLine(poll: Pick<Poll, 'expiresAt' | 'closedAt'>, now: number, t: Translate): string {
  const state = pollState(poll, now);
  if (state === 'closed') return t('poll.state.closed');
  const left = timeLeft(poll, now);
  if (state === 'ended' || left === null) return t('poll.state.ended');
  const { hours, minutes } = left;
  const time =
    hours === 0
      ? t('poll.time.minutes', { minutes })
      : minutes === 0
        ? t('poll.time.hours', { hours })
        : t('poll.time.hoursMinutes', { hours, minutes });
  return t('poll.state.open', { time });
}

export function votesText(count: number, t: Translate): string {
  return t(pluralKey('poll.votes', count), { count });
}

/** Whole percents; 0 before the first vote. */
export function percentOf(count: number, total: number): number {
  return total === 0 ? 0 : Math.round((count * 100) / total);
}
