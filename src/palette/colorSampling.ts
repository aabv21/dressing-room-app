// The color palette's only caller of garment-cutout's `averageColors`: the selfie's regions, read on the
// phone (docs/app.md#the-color-palette-srcpalette).
import { averageColors, canAverageColors, type NativeCropRect } from '../../modules/garment-cutout';

/** A mean color, 0–255 per channel, encoded sRGB. */
export type Rgb = { red: number; green: number; blue: number };

const clampUnit = (value: number): number => Math.min(1, Math.max(0, value));

/** False on a build from before APK 1.4.0 (or without the module): the palette then offers the quiz alone. */
export function canSampleColors(): boolean {
  return canAverageColors;
}

/**
 * Each rect's mean color, kept inside the photo, in order; null for a region with no usable pixel (all blown,
 * near black or transparent). Rejects `NativeUnavailableError` on an older build.
 */
export async function sampleColors(uri: string, rects: readonly NativeCropRect[]): Promise<(Rgb | null)[]> {
  const inside = rects.map((rect) => {
    const x = clampUnit(rect.x);
    const y = clampUnit(rect.y);
    return { x, y, width: clampUnit(rect.x + rect.width) - x, height: clampUnit(rect.y + rect.height) - y };
  });
  const averages = await averageColors(uri, inside);
  return inside.map((_, index) => {
    const average = averages.at(index);
    if (average === undefined || average.pixels <= 0) return null;
    const { red, green, blue } = average;
    return [red, green, blue].every(Number.isFinite) ? { red, green, blue } : null;
  });
}
