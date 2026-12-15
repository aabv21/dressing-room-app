import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';

import { removePhotoCaches } from '../closet/photoCache';
import { clearOutfitWidget } from '../widget/outfitWidgetStore';

const EXPORT_FILE = /^dressing-room-export-.*\.(json|zip)$/;

/** Where an export's photos wait between their download and their entry in the ZIP. */
export const exportPhotosFolder = (): Directory => new Directory(Paths.cache, 'export-photos');

/** expo-document-picker's copies of picked files, a closet export among them (the same folder on both platforms). */
const importCopiesFolder = (): Directory => new Directory(Paths.cache, 'DocumentPicker');

function removeFolder(folder: Directory): void {
  if (folder.exists) folder.delete();
}

/** Removes every data export ("Export my data") left in the cache directory, and any photo one left behind. */
export function removeExports(): void {
  for (const entry of Paths.cache.list()) {
    if (entry instanceof File && EXPORT_FILE.test(entry.name)) {
      entry.delete();
    }
  }
  removeFolder(exportPhotosFolder());
}

/** Removes the picked copies of imported files: each holds a whole export, body measurements included. */
export function removeImportCopies(): void {
  removeFolder(importCopiesFolder());
}

/**
 * After a confirmed deletion: drops the exports and imported copies (they hold the profile, body
 * measurements included), the picker's copies and the cut-out outputs (a mirror photo may show the person),
 * expo-image's memory and disk caches (garment photos), and the home-screen widget with its photo copies.
 * Best effort, each step on its own: a failure leaves that copy behind but never stops the rest.
 */
export async function forgetDeviceFiles(): Promise<void> {
  for (const remove of [removeExports, removeImportCopies, removePhotoCaches]) {
    try {
      remove();
    } catch {
      // The cache directory is the OS's to purge; the next export or import replaces whatever stayed.
    }
  }
  // Through async callbacks, so a call that throws instead of rejecting is settled as well.
  await Promise.allSettled(
    [() => Image.clearMemoryCache(), () => Image.clearDiskCache(), clearOutfitWidget].map(async (clear) => clear()),
  );
}
