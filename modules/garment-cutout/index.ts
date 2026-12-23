import { requireOptionalNativeModule } from 'expo';

/** The color fix's settings, each from -1 to 1; `auto` adds gray-world white balance first. */
export type AdjustOptions = { warmth: number; tint: number; exposure: number; auto: boolean };

/** A crop in fractions (0–1) of the upright photo, its EXIF orientation applied. */
export type NativeCropRect = { x: number; y: number; width: number; height: number };

/** A written image and its size in pixels. */
export type NativeImage = { uri: string; width: number; height: number };

/** A region's mean color (0–255 per channel, encoded sRGB) over `pixels` usable pixels; `pixels` 0 when none was. */
export type ColorAverage = { red: number; green: number; blue: number; pixels: number };

export interface GarmentCutoutNative {
  /** iOS 17+ (Vision foreground masks); on Android, Google Play services is available. */
  isAvailable(): boolean;
  /**
   * Removes the background of the photo at `uri`. Resolves a `file://` PNG with alpha, cropped to
   * the subject and written to the caches directory, or `null` when no subject is found. Any native
   * error rejects.
   */
  cutOut(uri: string): Promise<string | null>;
  /**
   * Fixes the light and white balance of the photo at `uri` (decoded at most 2048 px). Resolves a new
   * `file://` JPEG, or a PNG when the photo has alpha, in the caches directory. Missing before APK 1.4.0.
   */
  adjust?(uri: string, options: AdjustOptions): Promise<string>;
  /**
   * Cuts `rect` out of the photo at most `maxSide` px on its longest side, decoding only what the cut needs
   * (Android: the region alone; iOS: at most 4096 px). A PNG when the photo has alpha, else a JPEG. Missing
   * before APK 1.4.0.
   */
  crop?(uri: string, rect: NativeCropRect, maxSide: number): Promise<NativeImage>;
  /**
   * The mean color of each rect of the photo at `uri`, in order, from a decode of at most 512 px, leaving out
   * blown, near-black and transparent pixels. Missing before APK 1.4.0.
   */
  averageColors?(uri: string, rects: NativeCropRect[]): Promise<ColorAverage[]>;
}

// Optional so a build without the native module (Expo Go, web, a build from before the module) gets `null`
// instead of a crash at import time.
const native = requireOptionalNativeModule<GarmentCutoutNative>('GarmentCutout');

export default native;

/** Thrown by `adjust`, `crop` or `averageColors` on a build whose native module predates it. */
export class NativeUnavailableError extends Error {
  constructor(method: 'adjust' | 'crop' | 'averageColors') {
    super(`garment-cutout: this build has no ${method} (it needs APK 1.4.0 or later)`);
    this.name = 'NativeUnavailableError';
  }
}

/** Whether this build's native module has `adjust`; the app hides its color controls when it doesn't. */
export const canAdjust: boolean = typeof native?.adjust === 'function';

/** Whether it has `crop`; without it the app crops through expo-image-manipulator. */
export const canCrop: boolean = typeof native?.crop === 'function';

/** Whether it has `averageColors`; without it the color palette offers the quiz alone, no selfie. */
export const canAverageColors: boolean = typeof native?.averageColors === 'function';

export function adjust(uri: string, options: AdjustOptions): Promise<string> {
  if (native?.adjust === undefined) return Promise.reject(new NativeUnavailableError('adjust'));
  return native.adjust(uri, options);
}

export function crop(uri: string, rect: NativeCropRect, maxSide: number): Promise<NativeImage> {
  if (native?.crop === undefined) return Promise.reject(new NativeUnavailableError('crop'));
  return native.crop(uri, rect, maxSide);
}

export function averageColors(uri: string, rects: NativeCropRect[]): Promise<ColorAverage[]> {
  if (native?.averageColors === undefined) return Promise.reject(new NativeUnavailableError('averageColors'));
  return native.averageColors(uri, rects);
}
