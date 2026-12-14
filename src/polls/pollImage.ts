// A poll option's image: its card captured as PNG (react-native-view-shot writes PNG for anything but JPEG on
// iOS), then at most 600 px a side as WebP through expo-image-manipulator, which encodes WebP on both platforms.
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';
import { captureRef, releaseCapture } from 'react-native-view-shot';

export const POLL_IMAGE_MAX = 600;
const COMPRESS = 0.8;

function deleteQuietly(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Nothing left to clean up.
  }
}

/** The WebP's bytes; every temporary file and decoded image is let go, also on failure. */
export async function capturePollImage(target: Parameters<typeof captureRef>[0]): Promise<Uint8Array<ArrayBuffer>> {
  const png = await captureRef(target, { format: 'png', quality: 1, result: 'tmpfile' });
  let context: ReturnType<typeof ImageManipulator.manipulate> | null = null;
  const images: ImageRef[] = [];
  let webp: string | null = null;
  try {
    context = ImageManipulator.manipulate(png);
    let image = await context.renderAsync();
    images.push(image);
    if (Math.max(image.width, image.height) > POLL_IMAGE_MAX) {
      image = await context.resize(image.width >= image.height ? { width: POLL_IMAGE_MAX } : { height: POLL_IMAGE_MAX }).renderAsync();
      images.push(image);
    }
    webp = (await image.saveAsync({ format: SaveFormat.WEBP, compress: COMPRESS })).uri;
    return await new File(webp).bytes();
  } finally {
    for (const rendered of images) rendered.release();
    context?.release();
    releaseCapture(png);
    if (webp !== null) deleteQuietly(webp);
  }
}
