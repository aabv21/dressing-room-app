// The photo editor's pixels: a small preview copy, its crop for the color preview, and the final render,
// natively where the build can, so no decode holds more than the crop needs (docs/app.md#the-photo-editor-srcclosetphotoedit).
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';

import { deletePhoto, resizeFor } from '../upload/preparePhoto';
import { adjustPhoto, isNeutral, type ColorSettings } from './colorFix';
import { CROP_TARGET, cropDecodeSide, FULL_RECT, isFullRect, toPixelRect, type CropRect } from './cropRect';
import { canCropNatively, cropNatively } from './nativeCrop';

/** The photo to edit; `alpha`: it may have transparent pixels (a cut-out), so every save is a PNG. */
export type EditSource = { uri: string; alpha: boolean };

export type PhotoEdit = { crop: CropRect; color: ColorSettings };

export type Preview = { uri: string; width: number; height: number };

/** The editor's working copy: sharp enough on a phone screen, small enough to recolor in a blink. */
export const PREVIEW_SIDE = 1024;

const JPEG_COMPRESS = 0.92;

type Context = ReturnType<typeof ImageManipulator.manipulate>;

/**
 * One decode of `uri` within `decodeSide`, cut to `crop` (in that decode's pixels), at most `longestSide`
 * px, then saved; every image and context is released, whether it worked or not.
 */
async function render(uri: string, decodeSide: number, crop: CropRect | null, longestSide: number, alpha: boolean): Promise<Preview> {
  const contexts: Context[] = [];
  const images: ImageRef[] = [];
  const step = async (context: Context): Promise<ImageRef> => {
    contexts.push(context);
    const image = await context.renderAsync();
    images.push(image);
    return image;
  };
  try {
    let image = await step(ImageManipulator.manipulate(uri, { maxWidth: decodeSide, maxHeight: decodeSide }));
    if (crop !== null) image = await step(ImageManipulator.manipulate(image).crop(toPixelRect(crop, image.width, image.height)));
    // A decoder that ignored its bound would otherwise hand on a full-size photo.
    const resize = resizeFor(image.width, image.height, longestSide);
    if (resize !== null) image = await step(ImageManipulator.manipulate(image).resize(resize));
    const saved = await image.saveAsync(alpha ? { format: SaveFormat.PNG } : { format: SaveFormat.JPEG, compress: JPEG_COMPRESS });
    return { uri: saved.uri, width: image.width, height: image.height };
  } finally {
    for (const image of images) image.release();
    for (const context of contexts) context.release();
  }
}

export function makePreview(source: EditSource): Promise<Preview> {
  if (canCropNatively()) return cropNatively(source.uri, FULL_RECT, PREVIEW_SIDE);
  return render(source.uri, PREVIEW_SIDE, null, PREVIEW_SIDE, source.alpha);
}

/** The preview cut to `crop`, for the color preview; the preview itself when nothing is cut. */
export async function cropPreview(preview: Preview, crop: CropRect, alpha: boolean): Promise<string> {
  if (isFullRect(crop)) return preview.uri;
  return (await render(preview.uri, PREVIEW_SIDE, crop, PREVIEW_SIDE, alpha)).uri;
}

/**
 * The edited photo as a new cache file, or null when the edit changes nothing. The crop is the native region
 * decode, or (an older build) the source decoded just large enough to keep its pixels (`cropDecodeSide`,
 * `aspect` its width / height); the color fix then works on that crop, which is deleted once fixed.
 */
export async function renderEdit(source: EditSource, edit: PhotoEdit, aspect: number): Promise<string | null> {
  const cropped = !isFullRect(edit.crop);
  const colored = !isNeutral(edit.color);
  if (!cropped && !colored) return null;
  if (!cropped) return adjustPhoto(source.uri, edit.color);
  const crop = canCropNatively()
    ? await cropNatively(source.uri, edit.crop, CROP_TARGET)
    : await render(source.uri, cropDecodeSide(edit.crop, aspect), edit.crop, CROP_TARGET, source.alpha);
  if (!colored) return crop.uri;
  try {
    return await adjustPhoto(crop.uri, edit.color);
  } finally {
    deletePhoto(crop.uri);
  }
}
