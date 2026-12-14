// Where the selfie is sampled: the oval guide in the viewfinder and the regions inside it, mapped onto the
// photo (docs/app.md#the-color-palette-srcpalette).
import type { NativeCropRect } from '../../modules/garment-cutout';

export type Size = { width: number; height: number };

/** The oval guide, in fractions of the 3:4 viewfinder: centered, a little above the middle, head-shaped. */
export const OVAL = { x: 0.2, y: 0.17, width: 0.6, height: 0.62 } as const;

/**
 * The sampled regions in fractions of the oval's box, for a head that fills it: the hair above the forehead,
 * both eyes, both cheeks. Each pair mirrors the other, so the front camera's mirroring changes nothing.
 */
export const REGIONS = {
  hair: { x: 0.36, y: 0.04, width: 0.28, height: 0.08 },
  eyes: [
    { x: 0.26, y: 0.44, width: 0.14, height: 0.06 },
    { x: 0.6, y: 0.44, width: 0.14, height: 0.06 },
  ],
  cheeks: [
    { x: 0.22, y: 0.6, width: 0.16, height: 0.1 },
    { x: 0.62, y: 0.6, width: 0.16, height: 0.1 },
  ],
} as const;

/**
 * A rect in viewfinder fractions as fractions of the upright photo. The preview fills the viewfinder by
 * cropping the photo's longer side equally (cover), so only the photo's middle is on screen.
 */
export function toPhotoRect(rect: NativeCropRect, viewfinder: Size, photo: Size): NativeCropRect {
  const viewAspect = viewfinder.width / viewfinder.height;
  const photoAspect = photo.width / photo.height;
  if (photoAspect > viewAspect) {
    const shown = viewAspect / photoAspect;
    return { x: (1 - shown) / 2 + rect.x * shown, y: rect.y, width: rect.width * shown, height: rect.height };
  }
  const shown = photoAspect / viewAspect;
  return { x: rect.x, y: (1 - shown) / 2 + rect.y * shown, width: rect.width, height: rect.height * shown };
}

const inOval = ({ x, y, width, height }: NativeCropRect): NativeCropRect => ({
  x: OVAL.x + x * OVAL.width,
  y: OVAL.y + y * OVAL.height,
  width: width * OVAL.width,
  height: height * OVAL.height,
});

/** The five regions as photo fractions: hair, left eye, right eye, left cheek, right cheek. */
export function sampleRects(viewfinder: Size, photo: Size): NativeCropRect[] {
  return [REGIONS.hair, ...REGIONS.eyes, ...REGIONS.cheeks].map((region) => toPhotoRect(inOval(region), viewfinder, photo));
}
