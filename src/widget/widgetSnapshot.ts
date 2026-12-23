// The home-screen widget's props for today's outfit or for its empty state, in the app's language
// (docs/app.md#home-screen-widget-srcwidget).
import type { GarmentCategory, GarmentColor } from '../closet/catalog';
import { translate, type Locale, type MessageKey } from '../i18n';
import { capitalize, formatConditions, orderPieces, pieceLabel } from '../outfits/outfitDisplay';
import type { WeatherSummary } from '../outfits/types';
import { initialWidgetProps, type OutfitWidgetProps } from './widgetProps';

/** The widget's row holds four 48 dp tiles within its smallest size, 250×110 dp. */
export const MAX_WIDGET_PHOTOS = 4;

/** A piece as the widget shows it: `photoUri` is its thumbnail's copy for the widget, null for an empty tile. */
export type WidgetPiece = { category: GarmentCategory | null; colors: readonly GarmentColor[]; photoUri: string | null };

/** The pieces the widget has room for: the first four in slot order (outerwear first, shoes last). */
export function widgetPieces<T extends { category: GarmentCategory | null }>(pieces: readonly T[]): T[] {
  return orderPieces(pieces).slice(0, MAX_WIDGET_PHOTOS);
}

/** "Mon, Dec 14" / "Lun, 14 dic", at noon so the day is the day's in any time zone. */
function shortDay(day: string, locale: Locale): string {
  return capitalize(new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${day}T12:00:00`)));
}

export function emptySnapshot(locale: Locale): OutfitWidgetProps {
  return { ...initialWidgetProps, message: translate(locale, 'widget.open') };
}

export function outfitSnapshot(input: {
  day: string;
  locale: Locale;
  pieces: readonly WidgetPiece[];
  weather: WeatherSummary | null;
  worn: boolean;
}): OutfitWidgetProps {
  const { day, locale, weather } = input;
  const t = (key: MessageKey): string => translate(locale, key);
  const dayLabel = shortDay(day, locale);
  return {
    ...emptySnapshot(locale),
    kind: 'outfit',
    day,
    title: t(input.worn ? 'widget.title.worn' : 'widget.title'),
    line: weather === null ? dayLabel : `${dayLabel} · ${formatConditions(weather, locale)}`,
    staleLine: `${dayLabel} · ${t('widget.stale')}`,
    photos: widgetPieces(input.pieces).map((piece) => ({ uri: piece.photoUri, label: pieceLabel(piece, t) })),
  };
}
