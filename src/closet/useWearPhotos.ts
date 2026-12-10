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
  /** The signed thumbnail of the wear's current photo; undefined until it's signed. */
  thumbUrlOf: (wear: WearWithItems) => string | undefined;
  /** The wears whose photo is being saved or removed. */
  saving: ReadonlySet<string>;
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

/** `set` with `id` in or out, as a new set. */
function toggled(set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

/** `answer` is the fetch the wears came from: each new one (a focus, a reload) signs the thumbnails again. */
export function useWearPhotos(wears: readonly WearWithItems[], answer: unknown): WearPhotos {
  const { t } = useI18n();
  const { userId } = useAuth();
  const [changed, setChanged] = useState<ReadonlyMap<string, string | null>>(new Map());
  const [thumbs, setThumbs] = useState<ReadonlyMap<string, { at: string; url: string }>>(new Map());
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<WearPhotos['problem']>(null);

  const photoAtOf = useCallback(
    (wear: WearWithItems): string | null => (changed.has(wear.id) ? (changed.get(wear.id) ?? null) : (wear.photoAt ?? null)),
    [changed],
  );

  // Only for the photo it was signed for: right after a replace, the old URL would be cached as the new photo.
  const thumbUrlOf = useCallback(
    (wear: WearWithItems): string | undefined => {
      const signed = thumbs.get(wear.id);
      return signed !== undefined && signed.at === photoAtOf(wear) ? signed.url : undefined;
    },
    [thumbs, photoAtOf],
  );

  const signKey = wears
    .flatMap((wear) => {
      const at = photoAtOf(wear);
      return at === null ? [] : [`${wear.id}|${at}`];
    })
    .join(',');
  useEffect(() => {
    if (userId === null || signKey === '') return undefined;
    let current = true;
    const photos = signKey.split(',').map((entry) => {
      const bar = entry.indexOf('|');
      return { id: entry.slice(0, bar), at: entry.slice(bar + 1) };
    });
    signedPhotoUrls(photos.map(({ id }) => wearPhotoPath(userId, id, 'thumb'))).then(
      (urls) => {
        if (!current) return;
        setThumbs((previous) => {
          const next = new Map(previous);
          for (const { id, at } of photos) {
            const url = urls.get(wearPhotoPath(userId, id, 'thumb'));
            if (url !== undefined) next.set(id, { at, url });
          }
          return next;
        });
      },
      // Offline the thumbnail stays empty until the next answer; the photo is still there.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [userId, signKey, answer]);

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
      setSaving((current) => toggled(current, wear.id, true));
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
      setSaving((current) => toggled(current, wear.id, false));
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
      setSaving((current) => toggled(current, wear.id, true));
      setProblem(null);
      const result = await removeWearPhoto(userId, wear.id);
      setSaving((current) => toggled(current, wear.id, false));
      if (result.ok) {
        setChanged((previous) => new Map(previous).set(wear.id, null));
      } else {
        setProblem({ wearId: wear.id, problem: result.error });
      }
    },
    [userId],
  );

  return { photoAtOf, thumbUrlOf, saving, problem, pick, save, remove };
}
