// "Several from one photo"'s flow: one photo picked or shot, its 1024 px copy sent to `detect-garments`,
// the boxes ticked, adjusted or drawn, then each kept box cropped and queued
// (docs/app.md#several-from-one-photo-srcclosetfindgarments). Nothing outlives the screen but the queued crops.
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { useI18n } from '../../i18n';
import { localDate } from '../../lib/localDate';
import { announceForAccessibility } from '../../ui/a11y';
import { CROP_TARGET, type CropRect } from '../photoEdit/cropRect';
import { cropNatively } from '../photoEdit/nativeCrop';
import { makePreview, type Preview } from '../photoEdit/renderEdit';
import { deletePhoto, prepareDetectionPhoto } from '../upload/preparePhoto';
import { useUploadQueue } from '../UploadQueueProvider';
import { boxesFromDetection, type FoundBox, manualBox, MAX_BOXES } from './boxes';
import { detectGarments } from './findGarmentsClient';

export type PhotoSource = 'camera' | 'gallery';

export type FindPhase = 'pick' | 'opening' | 'finding' | 'review' | 'adjust' | 'adding' | 'added' | 'openFailed';

/** Why the boxes are what they are: `found` from Claude, else why the user draws them. */
export type FindNotice = 'found' | 'none' | 'network' | 'over_quota' | 'unavailable';

/** The box being adjusted, with its rect as the crop canvas last committed it; `isNew` for one being drawn. */
export type Editing = { box: FoundBox; rect: CropRect; isNew: boolean };

type Translate = ReturnType<typeof useI18n>['t'];

/** The photo's URI; null when canceled, denied or the picker failed (each said in an alert). */
async function pickPhoto(source: PhotoSource, t: Translate): Promise<string | null> {
  try {
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t('findGarments.cameraDenied'));
        return null;
      }
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: false });
    if (result.canceled) return null;
    return result.assets[0]?.uri ?? null;
  } catch {
    Alert.alert(t('closet.error.picker'));
    return null;
  }
}

export function useFindGarments(): {
  phase: FindPhase;
  preview: Preview | null;
  boxes: readonly FoundBox[];
  notice: FindNotice | null;
  editing: Editing | null;
  addFailed: boolean;
  /** A photo is held that leaving would discard. */
  hasWork: boolean;
  start: (source: PhotoSource) => Promise<void>;
  toggleKeep: (id: string) => void;
  toggleCutOut: (id: string) => void;
  adjust: (id: string) => void;
  addBox: () => void;
  setEditingRect: (rect: CropRect) => void;
  finishAdjust: (save: boolean) => void;
  /** True once the kept boxes are queued; the screen then leaves. */
  add: () => Promise<boolean>;
  discard: () => void;
  another: () => void;
} {
  const { t } = useI18n();
  const { enqueue } = useUploadQueue();
  const [phase, setPhase] = useState<FindPhase>('pick');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [boxes, setBoxes] = useState<readonly FoundBox[]>([]);
  const [notice, setNotice] = useState<FindNotice | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [addFailed, setAddFailed] = useState(false);
  // The source (a camera shot sits in the app's cache until deleted; a library pick is the user's own) and the preview file.
  const photo = useRef<{ uri: string; shot: boolean } | null>(null);
  const previewUri = useRef<string | null>(null);
  // Bumped on every new photo and on leaving, so an answer for an older one is dropped.
  const generation = useRef(0);
  const busy = useRef(false);
  const drawn = useRef(0);

  const dropFiles = useCallback(() => {
    if (previewUri.current !== null) deletePhoto(previewUri.current);
    if (photo.current?.shot === true) deletePhoto(photo.current.uri);
    previewUri.current = null;
    photo.current = null;
  }, []);

  const discard = useCallback(() => {
    generation.current += 1;
    dropFiles();
  }, [dropFiles]);

  // Leaving by any way drops what's held, and a late answer finds nothing to update.
  useEffect(() => discard, [discard]);

  const start = useCallback(
    async (source: PhotoSource) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const uri = await pickPhoto(source, t);
        if (uri === null) return;
        const current = (generation.current += 1);
        photo.current = { uri, shot: source === 'camera' };
        setPhase('opening');
        let made: Preview;
        try {
          made = await makePreview({ uri, alpha: false });
        } catch {
          if (current !== generation.current) return;
          dropFiles();
          setPhase('openFailed');
          return;
        }
        if (current !== generation.current) {
          deletePhoto(made.uri);
          return;
        }
        previewUri.current = made.uri;
        setPreview(made);
        setPhase('finding');
        let outcome: Awaited<ReturnType<typeof detectGarments>>;
        try {
          outcome = await detectGarments({ image: await prepareDetectionPhoto(made.uri), date: localDate() });
        } catch {
          outcome = { ok: false, error: 'unavailable' };
        }
        if (current !== generation.current) return;
        if (outcome.ok) {
          setBoxes(boxesFromDetection(outcome.result.garments));
          setNotice(outcome.result.garments.length > 0 ? 'found' : 'none');
        } else {
          setBoxes([]);
          setNotice(outcome.error === 'network' || outcome.error === 'over_quota' ? outcome.error : 'unavailable');
        }
        setPhase('review');
      } finally {
        busy.current = false;
      }
    },
    [t, dropFiles],
  );

  const update = useCallback((id: string, change: (box: FoundBox) => FoundBox) => {
    setBoxes((current) => current.map((box) => (box.id === id ? change(box) : box)));
  }, []);

  const toggleKeep = useCallback(
    (id: string) => {
      update(id, (box) => ({ ...box, keep: !box.keep }));
    },
    [update],
  );

  const toggleCutOut = useCallback(
    (id: string) => {
      update(id, (box) => ({ ...box, cutOut: !box.cutOut }));
    },
    [update],
  );

  const adjust = useCallback(
    (id: string) => {
      const box = boxes.find((candidate) => candidate.id === id);
      if (box === undefined) return;
      setEditing({ box, rect: box.rect, isNew: false });
      setPhase('adjust');
    },
    [boxes],
  );

  const addBox = useCallback(() => {
    if (boxes.length >= MAX_BOXES) return;
    drawn.current += 1;
    const box = manualBox(drawn.current);
    setEditing({ box, rect: box.rect, isNew: true });
    setPhase('adjust');
  }, [boxes.length]);

  const setEditingRect = useCallback((rect: CropRect) => {
    setEditing((current) => (current === null ? null : { ...current, rect }));
  }, []);

  const finishAdjust = useCallback(
    (save: boolean) => {
      if (editing !== null && save) {
        const { box, rect, isNew } = editing;
        if (isNew) setBoxes((current) => [...current, { ...box, rect }]);
        else update(box.id, (existing) => ({ ...existing, rect }));
      }
      setEditing(null);
      setPhase('review');
    },
    [editing, update],
  );

  const add = useCallback(async () => {
    const source = photo.current;
    const kept = boxes.filter((box) => box.keep);
    if (busy.current || source === null || kept.length === 0) return false;
    busy.current = true;
    const current = generation.current;
    setPhase('adding');
    setAddFailed(false);
    const crops: { uri: string; cutOut: boolean }[] = [];
    try {
      for (const box of kept) {
        const crop = await cropNatively(source.uri, box.rect, CROP_TARGET);
        crops.push({ uri: crop.uri, cutOut: box.cutOut });
      }
    } catch {
      // All or nothing: a retry crops every box again, so nothing is queued twice.
      for (const crop of crops) deletePhoto(crop.uri);
      busy.current = false;
      if (current !== generation.current) return false;
      setAddFailed(true);
      setPhase('review');
      announceForAccessibility(t('findGarments.addFailed'));
      return false;
    }
    if (current !== generation.current) {
      for (const crop of crops) deletePhoto(crop.uri);
      busy.current = false;
      return false;
    }
    enqueue(crops);
    // The queue copied each crop into its own folder.
    for (const crop of crops) deletePhoto(crop.uri);
    discard();
    busy.current = false;
    setPhase('added');
    return true;
  }, [boxes, enqueue, discard, t]);

  const another = useCallback(() => {
    discard();
    setPreview(null);
    setBoxes([]);
    setNotice(null);
    setPhase('pick');
  }, [discard]);

  const hasWork = phase === 'opening' || phase === 'finding' || phase === 'review' || phase === 'adjust' || phase === 'adding';

  return {
    phase,
    preview,
    boxes,
    notice,
    editing,
    addFailed,
    hasWork,
    start,
    toggleKeep,
    toggleCutOut,
    adjust,
    addBox,
    setEditingRect,
    finishAdjust,
    add,
    discard,
    another,
  };
}
