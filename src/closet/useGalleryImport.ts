import * as ImagePicker from 'expo-image-picker';
import { useCallback } from 'react';
import { Alert } from 'react-native';

import { useI18n } from '../i18n';
import type { GarmentDetails } from './garmentDetails';
import { useUploadQueue } from './UploadQueueProvider';

const GALLERY_SELECTION_LIMIT = 30;

/**
 * The gallery's two ways in: up to 30 photos at once, or one screenshot cropped to the piece (the
 * system crop: free on Android, square on iOS). Each answers true when anything was enqueued.
 */
export function useGalleryImport(): {
  pickFromGallery: () => Promise<boolean>;
  pickScreenshot: (details?: GarmentDetails | null) => Promise<boolean>;
} {
  const { t } = useI18n();
  const { enqueue } = useUploadQueue();

  const pick = useCallback(
    async (options: ImagePicker.ImagePickerOptions): Promise<string[] | null> => {
      try {
        const result = await ImagePicker.launchImageLibraryAsync(options);
        return result.canceled ? null : result.assets.map((asset) => asset.uri);
      } catch {
        // The system picker failed to open (no photo access, a broken picker): say so.
        Alert.alert(t('closet.error.picker'));
        return null;
      }
    },
    [t],
  );

  const pickFromGallery = useCallback(async () => {
    const uris = await pick({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: GALLERY_SELECTION_LIMIT, quality: 1 });
    if (uris === null) return false;
    enqueue(uris);
    return true;
  }, [enqueue, pick]);

  // Editing excludes multiple selection, so this is always one photo.
  const pickScreenshot = useCallback(
    async (details: GarmentDetails | null = null) => {
      const uris = await pick({ mediaTypes: ['images'], allowsEditing: true, quality: 1 });
      return uris !== null && enqueue(uris, details) > 0;
    },
    [enqueue, pick],
  );

  return { pickFromGallery, pickScreenshot };
}
