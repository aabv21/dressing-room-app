// The recap's words, shared by the screen and the image so both say the same.
import { dateFormat, formatMonthTitle, utcDate } from '../closet/dayLabels';
import type { Locale, MessageKey } from '../i18n';
import { pieceLabel } from '../outfits/outfitDisplay';
import type { Recap, RecapPeriod } from './recap';

type Translate = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

/** "November 2026", "December 2026 so far", "2026". */
export function recapPeriodLabel({ kind, from, soFar }: RecapPeriod, t: Translate, locale: Locale): string {
  const year = from.slice(0, 4);
  const name = kind === 'year' ? year : formatMonthTitle(locale, Number(year), Number(from.slice(5, 7)));
  return soFar ? t('recap.soFar', { period: name }) : name;
}

/** The month alone, as it reads inside a sentence: "November" / "noviembre". */
export function monthName(month: string, locale: Locale): string {
  return dateFormat(locale, { month: 'long' }).format(utcDate(`${month}-01`));
}

/** The period inside a sentence, under its full label: "November" / "noviembre", or "2026". */
export function periodName({ kind, from }: RecapPeriod, locale: Locale): string {
  return kind === 'year' ? from.slice(0, 4) : monthName(from.slice(0, 7), locale);
}

/** The sentences under the pieces. Never the cost per wear: these are in the image too. */
export function recapSentences(
  { closet, rediscovered, bestMonth }: Recap,
  period: RecapPeriod,
  t: Translate,
  locale: Locale,
): { id: 'closet' | 'rediscovered' | 'bestMonth'; text: string }[] {
  return [
    ...(closet === null ? [] : [{ id: 'closet' as const, text: t('recap.closet', { ...closet, period: periodName(period, locale) }) }]),
    ...(rediscovered === null
      ? []
      : [{ id: 'rediscovered' as const, text: t('recap.rediscovered', { piece: pieceLabel(rediscovered, t) }) }]),
    ...(bestMonth === null
      ? []
      : [{ id: 'bestMonth' as const, text: t('recap.bestMonth', { month: monthName(bestMonth.month, locale), count: bestMonth.outfits }) }]),
  ];
}
