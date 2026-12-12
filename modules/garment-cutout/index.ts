import { requireOptionalNativeModule } from 'expo';

/** The color fix's settings, each from -1 to 1; `auto` adds gray-world white balance first. */
export type AdjustOptions = { warmth: number; tint: number; exposure: number; auto: boolean };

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
}

// Optional so a build without the native module (Expo Go, web, a build from before the module) gets `null`
// instead of a crash at import time.
const native = requireOptionalNativeModule<GarmentCutoutNative>('GarmentCutout');

export default native;

/** Thrown by `adjust` on a build whose native module predates it. */
export class AdjustUnavailableError extends Error {
  constructor() {
    super('garment-cutout: this build has no adjust (it needs APK 1.4.0 or later)');
    this.name = 'AdjustUnavailableError';
  }
}

/** Whether this build's native module has `adjust`; the app hides its color controls when it doesn't. */
export const canAdjust: boolean = typeof native?.adjust === 'function';

export function adjust(uri: string, options: AdjustOptions): Promise<string> {
  if (native?.adjust === undefined) return Promise.reject(new AdjustUnavailableError());
  return native.adjust(uri, options);
}
