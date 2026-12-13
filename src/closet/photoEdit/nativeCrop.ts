// The photo editor's only caller of garment-cutout's `crop`: the region decode that keeps memory to
// the crop's size (docs/app.md#the-photo-editor-srcclosetphotoedit).
import { canCrop, crop, type NativeImage } from '../../../modules/garment-cutout';
import type { CropRect } from './cropRect';

const clampUnit = (value: number): number => Math.min(1, Math.max(0, value));

/** False on a build whose module predates `crop` (an older dev build): the editor crops in JS then. */
export function canCropNatively(): boolean {
  return canCrop;
}

/** The rect, kept inside the photo, cut out at most `maxSide` px; rejects `NativeUnavailableError` without it. */
export function cropNatively(uri: string, rect: CropRect, maxSide: number): Promise<NativeImage> {
  const x = clampUnit(rect.x);
  const y = clampUnit(rect.y);
  return crop(uri, { x, y, width: clampUnit(rect.x + rect.width) - x, height: clampUnit(rect.y + rect.height) - y }, maxSide);
}
