// The closet's calendar-day labels (the Diary, Saved, Stats and the garment history), with no component
// or data client behind them.
import type { Locale } from '../i18n';
import { capitalize } from '../outfits/outfitDisplay';

const formats = new Map<string, Intl.DateTimeFormat>();

/** A cached UTC formatter: diary days are calendar dates, so no timezone may shift them. */
export function dateFormat(locale: Locale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
    formats.set(key, format);
  }
  return format;
}

export function utcDate(day: string): Date {
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))));
}

/** "October 2026" / "Octubre 2026": joined by hand, since Spanish's own pattern is "octubre de 2026". */
export function formatMonthTitle(locale: Locale, year: number, month: number): string {
  const name = dateFormat(locale, { month: 'long' }).format(new Date(Date.UTC(year, month - 1, 1)));
  return `${capitalize(name)} ${String(year)}`;
}

/** "Wednesday 28" / "Miércoles 28". */
export function formatDayTitle(locale: Locale, day: string): string {
  const weekday = dateFormat(locale, { weekday: 'long' }).format(utcDate(day));
  return `${capitalize(weekday)} ${String(Number(day.slice(8, 10)))}`;
}

/** "November 7" / "7 de noviembre": a calendar day without its year. */
export function formatMonthDay(locale: Locale, day: string): string {
  return dateFormat(locale, { month: 'long', day: 'numeric' }).format(utcDate(day));
}

/** "Monday, December 7" / "Lunes, 7 de diciembre": one diary day, named in full. */
export function formatDiaryDay(locale: Locale, day: string): string {
  return capitalize(dateFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' }).format(utcDate(day)));
}

/** "November 20" in the device's time zone, with the year only when it isn't this one. */
export function formatSavedDate(locale: Locale, savedAt: string, now: Date = new Date()): string {
  const date = new Date(savedAt);
  const options: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric' };
  if (date.getFullYear() !== now.getFullYear()) options.year = 'numeric';
  return new Intl.DateTimeFormat(locale, options).format(date);
}
