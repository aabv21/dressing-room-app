// The Diary's outfit photos: signed thumbnails for the wears shown, and picking, saving and removing
// one (docs/app.md#closet-srccloset). Nothing is queued: offline, the save says so.
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { deletionState } from '../account/deletionMarker';
import { useAuth } from '../auth/AuthProvider';
import { useI18n } from '../i18n';
import type { RequestError } from '../lib/requestResult';
import { attachWearPhoto, removeWearPhoto, wearPhotoPath, type AttachResult, type WearWithItems } from '../stats/wearsRepository';
import { signedPhotoUrls } from './garmentRepository';
import { deletePhoto, prepareOutfitPhoto } from './upload/preparePhoto';

export type PhotoSource = 'camera' | 'library';

/** Why a photo didn't change: a request failure, or the camera permission refused. */
export type PhotoProblem = RequestError | 'denied';

export type WearPhotos = {
  /** The wear's photo time (its cache key): this session's change, else the row's; null when it has none. */
  photoAtOf: (wear: WearWithItems) => string | null;
  /** Signed thumbnail URLs by wear id. */
  thumbs: ReadonlyMap<string, string>;
  /** The wear whose photo is being saved or removed. */
  busy: string | null;
  problem: { wearId: string; problem: PhotoProblem } | null;
  /** The picked photo's file, or null when cancelled or refused (a refusal sets `problem`). */
  pick: (wear: WearWithItems, source: PhotoSource) => Promise<string | null>;
  save: (wear: WearWithItems, sourceUri: string) => Promise<void>;
  remove: (wear: WearWithItems) => Promise<void>;
};

async function launch(source: PhotoSource): Promise<ImagePicker.ImagePickerResult | 'denied'> {
  if (source === 'library') {
    return ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false, quality: 1 });
  }
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return 'denied';
  return ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
}

export function useWearPhotos(wears: readonly WearWithItems[]): WearPhotos {
  const { t } = useI18n();
  const { userId } = useAuth();
  const [changed, setChanged] = useState<ReadonlyMap<string, string | null>>(new Map());
  const [thumbs, setThumbs] = useState<ReadonlyMap<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<WearPhotos['problem']>(null);

  const photoAtOf = useCallback(
    (wear: WearWithItems): string | null => (changed.has(wear.id) ? (changed.get(wear.id) ?? null) : (wear.photoAt ?? null)),
    [changed],
  );

  // Re-signed when a photo appears or changes: a replaced photo keeps its path, so only a new URL is sure to be fresh.
  const signKey = wears
    .flatMap((wear) => {
      const at = photoAtOf(wear);
      return at === null ? [] : [`${wear.id}|${at}`];
    })
    .join(',');
  useEffect(() => {
    if (userId === null || signKey === '') return undefined;
    let current = true;
    const ids = signKey.split(',').map((entry) => entry.slice(0, entry.indexOf('|')));
    signedPhotoUrls(ids.map((id) => wearPhotoPath(userId, id, 'thumb'))).then(
      (urls) => {
        if (!current) return;
        setThumbs((previous) => {
          const next = new Map(previous);
          for (const id of ids) {
            const url = urls.get(wearPhotoPath(userId, id, 'thumb'));
            if (url !== undefined) next.set(id, url);
          }
          return next;
        });
      },
      // Offline the thumbnail stays empty; the photo is still there.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [userId, signKey]);

  const pick = useCallback(
    async (wear: WearWithItems, source: PhotoSource): Promise<string | null> => {
      setProblem(null);
      let result: Awaited<ReturnType<typeof launch>>;
      try {
        result = await launch(source);
      } catch {
        // The system picker or camera failed to open: say so.
        Alert.alert(t('closet.error.picker'));
        return null;
      }
      if (result === 'denied') {
        setProblem({ wearId: wear.id, problem: 'denied' });
        return null;
      }
      return result.canceled ? null : (result.assets[0]?.uri ?? null);
    },
    [t],
  );

  const save = useCallback(
    async (wear: WearWithItems, sourceUri: string) => {
      if (userId === null) return;
      setBusy(wear.id);
      setProblem(null);
      let files: { fullUri: string; thumbUri: string } | null = null;
      let result: AttachResult;
      try {
        // Like the upload queue: after the server's last sweep, a photo would outlive the account.
        if (deletionState(userId) !== null) throw new Error('account deletion unconfirmed');
        files = await prepareOutfitPhoto(sourceUri);
        result = await attachWearPhoto(userId, wear.id, files);
      } catch {
        result = { ok: false, error: 'unknown' };
      } finally {
        // Nothing waits for a retry: the picked copy and the prepared pair go either way.
        deletePhoto(sourceUri);
        if (files !== null) {
          deletePhoto(files.fullUri);
          deletePhoto(files.thumbUri);
        }
      }
      setBusy(null);
      if (result.ok) {
        const { photoAt } = result;
        setChanged((previous) => new Map(previous).set(wear.id, photoAt));
      } else {
        setProblem({ wearId: wear.id, problem: result.error });
      }
    },
    [userId],
  );

  const remove = useCallback(
    async (wear: WearWithItems) => {
      if (userId === null) return;
      setBusy(wear.id);
      setProblem(null);
      const result = await removeWearPhoto(userId, wear.id);
      setBusy(null);
      if (result.ok) {
        setChanged((previous) => new Map(previous).set(wear.id, null));
        setThumbs((previous) => {
          const next = new Map(previous);
          next.delete(wear.id);
          return next;
        });
      } else {
        setProblem({ wearId: wear.id, problem: result.error });
      }
    },
    [userId],
  );

  return { photoAtOf, thumbs, busy, problem, pick, save, remove };
}
