// Local calendar days as `YYYY-MM-DD`, with all arithmetic on UTC-anchored `Date`s so it never shifts
// with the host's timezone.

export type Period = 'week' | 'month' | 'sixMonths';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Parses a `YYYY-MM-DD` string as a UTC instant (midnight UTC that day). */
function toUtcDate(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1));
}

/** Formats a UTC instant back to `YYYY-MM-DD`, reading the UTC fields (never local time). */
function toDayString(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dayOfMonth = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${dayOfMonth}`;
}

export function addDays(day: string, n: number): string {
  return toDayString(new Date(toUtcDate(day).getTime() + n * DAY_MS));
}

/** Calendar days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcDate(to).getTime() - toUtcDate(from).getTime()) / DAY_MS);
}

/** The inclusive `[from, to]` local-day range for `period`, ending on `today`. */
export function periodRange(period: Period, today: string): { from: string; to: string } {
  if (period === 'week') {
    return { from: addDays(today, -6), to: today };
  }
  if (period === 'month') {
    return { from: `${today.slice(0, 7)}-01`, to: today };
  }
  return { from: addDays(today, -181), to: today };
}

/** Monday-first day-of-week index (0 = Monday … 6 = Sunday); `Date.getUTCDay()` is Sunday-first. */
function mondayFirstDow(date: Date): number {
  return (date.getUTCDay() + 6) % 7;
}

/** The Sunday that ends `day`'s Monday-first week. */
export function endOfWeek(day: string): string {
  return addDays(day, 6 - mondayFirstDow(toUtcDate(day)));
}

/** The last day of `day`'s month. */
export function endOfMonth(day: string): string {
  const date = toUtcDate(day);
  return toDayString(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)));
}

/** 42 cells (6 Monday-first weeks), padded with the neighboring months' days. */
export function monthGrid(year: number, month: number): { day: string; inMonth: boolean }[] {
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const start = new Date(firstOfMonth.getTime() - mondayFirstDow(firstOfMonth) * DAY_MS);

  const cells: { day: string; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i += 1) {
    const cellDate = new Date(start.getTime() + i * DAY_MS);
    cells.push({ day: toDayString(cellDate), inMonth: cellDate.getUTCMonth() === month - 1 });
  }
  return cells;
}

/**
 * How far back Stats and the challenge screen read (and store) the wear history: a shown challenge started at
 * most 196 days ago (182 open, plus 14 for a closed one's summary) and looks at most 169 days before its start.
 */
export const STATS_HISTORY_DAYS = 365;
