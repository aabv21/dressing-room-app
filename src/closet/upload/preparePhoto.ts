import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';

import { cutOutGarment } from './cutout';

type Target = { longestSide: number; compress: number };

const FULL: Target = { longestSide: 784, compress: 0.8 };
// Boxes are drawn on the editor's 1024 px copy, and Claude reads the same pixels.
const DETECTION: Target = { longestSide: 1024, compress: FULL.compress };
const THUMB: Target = { longestSide: 256, compress: 0.7 };
// A full-body photo is viewed full screen, so it keeps more pixels than a garment's; still far under 2 MiB.
const OUTFIT_FULL: Target = { longestSide: 1280, compress: FULL.compress };

/** Brings the longer side down to `target` (`null`: never upscale); one side keeps the aspect ratio. */
export function resizeFor(width: number, height: number, target: number): { width: number } | { height: number } | null {
  if (Math.max(width, height) <= target) return null;
  return width >= height ? { width: target } : { height: target };
}

/** Deletes a file the app created (a camera shot, a temporary render); a missing one is fine. */
export function deletePhoto(uri: string): void {
  deleteQuietly(uri);
}

function deleteQuietly(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Nothing left to clean up.
  }
}

/** Out of the caches directory, which the OS may purge while an item waits offline; the queue deletes it on commit. */
function moveIntoUploads(uri: string): string {
  const uploads = new Directory(Paths.document, 'uploads');
  uploads.create({ intermediates: true, idempotent: true });
  const file = new File(uri);
  const destination = new File(uploads, file.name);
  file.moveSync(destination, { overwrite: true });
  return destination.uri;
}

type Context = ReturnType<typeof ImageManipulator.manipulate>;

/**
 * Renders again resized if a decoder ignored its load options; every image rendered goes to `images` so
 * the caller can release it.
 */
async function renderWithin(context: Context, longestSide: number, images: ImageRef[]): Promise<ImageRef> {
  const rendered = await context.renderAsync();
  images.push(rendered);
  const resize = resizeFor(rendered.width, rendered.height, longestSide);
  if (resize === null) return rendered;
  const resized = await context.resize(resize).renderAsync();
  images.push(resized);
  return resized;
}

async function saveWebp(image: ImageRef, target: Target): Promise<string> {
  const saved = await image.saveAsync({ format: SaveFormat.WEBP, compress: target.compress });
  return saved.uri;
}

/**
 * One decode of `input` downsampled to `full` while decoding, then the thumbnail from that image; each
 * saved WebP goes through `keep` (where it should live). A half-prepared pair is only litter (a retry
 * starts from the source), so it's deleted on failure.
 */
async function renderPair(input: string, full: Target, keep: (uri: string) => string): Promise<{ fullUri: string; thumbUri: string }> {
  const contexts: Context[] = [];
  const images: ImageRef[] = [];
  let fullUri: string | null = null;
  try {
    const fullContext = ImageManipulator.manipulate(input, { maxWidth: full.longestSide, maxHeight: full.longestSide });
    contexts.push(fullContext);
    const fullImage = await renderWithin(fullContext, full.longestSide, images);
    fullUri = keep(await saveWebp(fullImage, full));

    const thumbContext = ImageManipulator.manipulate(fullImage);
    contexts.push(thumbContext);
    const thumb = await renderWithin(thumbContext, THUMB.longestSide, images);
    const thumbUri = keep(await saveWebp(thumb, THUMB));
    return { fullUri, thumbUri };
  } catch (error) {
    if (fullUri !== null) deleteQuietly(fullUri);
    throw error;
  } finally {
    // Decoded bitmaps are large; free them now rather than whenever the JS garbage collector runs.
    for (const image of images) image.release();
    for (const context of contexts) context.release();
  }
}

/**
 * One decode, downsampled while decoding (iOS CGImageSource with EXIF orientation, Android Glide); the
 * thumbnail comes from the full image. The cut-out PNG is temporary; `cutOut: false` (an edited photo kept
 * as it is) skips it.
 * NOTE: Glide rounds its sample for quality, so a decode can reach just under twice 784 px a side (about 10 MB) before it scales; upgrade: garment-cutout's bounded `crop`; trigger: an out-of-memory report from prepare.
 */
export function preparePhoto(sourceUri: string, { cutOut = true }: { cutOut?: boolean } = {}): Promise<{ fullUri: string; thumbUri: string }> {
  return cutOut ? cutOutPair(sourceUri, moveIntoUploads) : renderPair(sourceUri, FULL, moveIntoUploads);
}

async function cutOutPair(sourceUri: string, keep: (uri: string) => string): Promise<{ fullUri: string; thumbUri: string }> {
  const cutoutUri = await cutOutGarment(sourceUri);
  try {
    return await renderPair(cutoutUri ?? sourceUri, FULL, keep);
  } finally {
    if (cutoutUri !== null) deleteQuietly(cutoutUri);
  }
}

/** A checked piece saved to the wishlist: an upload's cut-out pair, kept in the cache for the caller to delete once sent. */
export function prepareWishlistPhoto(sourceUri: string): Promise<{ fullUri: string; thumbUri: string }> {
  return cutOutPair(sourceUri, (uri) => uri);
}

/** A diary outfit photo: the same pipeline without the cut-out (it's a person), kept in the cache for the caller to delete once sent. */
export function prepareOutfitPhoto(sourceUri: string): Promise<{ fullUri: string; thumbUri: string }> {
  return renderPair(sourceUri, OUTFIT_FULL, (uri) => uri);
}

/**
 * "Should I buy it?"'s photo: the same cut-out and 784 px WebP as an upload, answered as base64 and never
 * kept (the saved WebP and the cut-out are deleted). Throws when the photo can't be decoded.
 */
export async function prepareCheckPhoto(sourceUri: string): Promise<string> {
  const cutoutUri = await cutOutGarment(sourceUri);
  const contexts: Context[] = [];
  const images: ImageRef[] = [];
  let savedUri: string | null = null;
  try {
    const context = ImageManipulator.manipulate(cutoutUri ?? sourceUri, { maxWidth: FULL.longestSide, maxHeight: FULL.longestSide });
    contexts.push(context);
    const full = await renderWithin(context, FULL.longestSide, images);
    const saved = await full.saveAsync({ format: SaveFormat.WEBP, compress: FULL.compress, base64: true });
    savedUri = saved.uri;
    if (saved.base64 === undefined) throw new Error('no base64 from the encoder');
    return saved.base64;
  } finally {
    for (const image of images) image.release();
    for (const context of contexts) context.release();
    if (savedUri !== null) deleteQuietly(savedUri);
    if (cutoutUri !== null) deleteQuietly(cutoutUri);
  }
}

/**
 * "Several from one photo"'s request: the editor's 1024 px copy (already upright and small) as a WebP in
 * base64, with no cut-out (it's a person and several pieces); the saved file is deleted.
 */
export async function prepareDetectionPhoto(previewUri: string): Promise<string> {
  const contexts: Context[] = [];
  const images: ImageRef[] = [];
  let savedUri: string | null = null;
  try {
    const context = ImageManipulator.manipulate(previewUri, { maxWidth: DETECTION.longestSide, maxHeight: DETECTION.longestSide });
    contexts.push(context);
    const image = await renderWithin(context, DETECTION.longestSide, images);
    const saved = await image.saveAsync({ format: SaveFormat.WEBP, compress: DETECTION.compress, base64: true });
    savedUri = saved.uri;
    if (saved.base64 === undefined) throw new Error('no base64 from the encoder');
    return saved.base64;
  } finally {
    for (const image of images) image.release();
    for (const context of contexts) context.release();
    if (savedUri !== null) deleteQuietly(savedUri);
  }
}
