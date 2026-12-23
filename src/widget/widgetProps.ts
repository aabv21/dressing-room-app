// What the home-screen widget draws: the props the app hands expo-widgets. The widget's build-time layout
// registry bundles this file too, so it imports only the theme (docs/app.md#home-screen-widget-srcwidget).
import { fontSizes, widgetPalettes, type ColorScheme, type WidgetPalette } from '../ui/theme';

/** Opens the app on Today. */
export const WIDGET_URL = 'dressingroom://';

/** A tile: the copied thumbnail's `file://` URI (null for an empty tile) and the piece's name for a screen reader. */
export type WidgetPhoto = { uri: string | null; label: string };

export type OutfitWidgetProps = {
  /** `empty`: signed out, deleted, or nothing written yet; only `message` shows. */
  kind: 'outfit' | 'empty';
  /** The local day (`YYYY-MM-DD`) the outfit is for; the widget compares it with the day it's drawn on. */
  day: string | null;
  title: string;
  /** The day and the weather. */
  line: string;
  /** The day and "Open for today's", for a widget drawn on a later day. */
  staleLine: string;
  message: string;
  photos: readonly WidgetPhoto[];
  url: string;
  palettes: Readonly<Record<ColorScheme, WidgetPalette>>;
  sizes: { title: number; line: number; tile: number };
};

/** Until the app first writes: the app's name alone, the same in either language. */
export const initialWidgetProps: OutfitWidgetProps = {
  kind: 'empty',
  day: null,
  title: '',
  line: '',
  staleLine: '',
  message: 'Dressing Room',
  photos: [],
  url: WIDGET_URL,
  palettes: widgetPalettes,
  sizes: { title: fontSizes.body, line: fontSizes.caption, tile: fontSizes.micro },
};
