// The photo editor's color settings and the only caller of garment-cutout's `adjust`
// (docs/app.md#the-photo-editor-srcclosetphotoedit).
import { adjust, canAdjust, type AdjustOptions } from '../../../modules/garment-cutout';

export type ColorSettings = AdjustOptions;

export const NEUTRAL_COLOR: ColorSettings = { warmth: 0, tint: 0, exposure: 0, auto: false };

/** The sliders run from -100 to 100 in whole steps; the settings from -1 to 1. */
const SLIDER_RANGE = 100;

const clampUnit = (value: number): number => Math.min(1, Math.max(-1, value));

export function isNeutral(settings: ColorSettings): boolean {
  return settings.warmth === 0 && settings.tint === 0 && settings.exposure === 0 && !settings.auto;
}

/** False on a build from before APK 1.4.0 (or without the module): the editor then offers only the crop. */
export function canFixColor(): boolean {
  return canAdjust;
}

/** A new file with the settings applied; rejects `AdjustUnavailableError` on an older build. */
export function adjustPhoto(uri: string, settings: ColorSettings): Promise<string> {
  return adjust(uri, {
    warmth: clampUnit(settings.warmth),
    tint: clampUnit(settings.tint),
    exposure: clampUnit(settings.exposure),
    auto: settings.auto,
  });
}

export function sliderValue(setting: number): number {
  return Math.round(clampUnit(setting) * SLIDER_RANGE);
}

export function fromSlider(value: number): number {
  return clampUnit(value / SLIDER_RANGE);
}
