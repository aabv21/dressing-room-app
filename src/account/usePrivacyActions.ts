import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { useUploadQueue } from '../closet/UploadQueueProvider';
import type { MessageKey } from '../i18n';
import { useI18n } from '../i18n';
import { announceForAccessibility } from '../ui/a11y';
import { exportData, exportFileName, type DataExport } from './accountClient';
import { writeExportFile } from './archiveFiles';
import { deletionMessage, runDeletion, sessionStillFor } from './deletionFlow';
import { removeExports } from './deviceFiles';

type Action = { run: () => void; busy: boolean; error: MessageKey | undefined };

/** The export also reports its photos' progress, and a notice when it fell back to the JSON alone. */
type ExportAction = Action & { progress: { done: number; total: number } | null; notice: MessageKey | undefined };

const ZIP_SHARE = { mimeType: 'application/zip', UTI: 'public.zip-archive' };
const JSON_SHARE = { mimeType: 'application/json', UTI: 'public.json' };

/** Keeps state updates for a screen that may unmount mid-request (a deletion signs out). */
function useMounted(): { readonly current: boolean } {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

/** The ZIP with the photos; when any photo fails, the JSON alone, as before photos went in (`withPhotos` false). */
async function writeExport(data: DataExport, onProgress: (done: number, total: number) => void): Promise<{ uri: string; withPhotos: boolean }> {
  try {
    return { uri: (await writeExportFile(data, onProgress)).uri, withPhotos: true };
  } catch {
    const file = new File(Paths.cache, exportFileName());
    await file.write(JSON.stringify(data, null, 2));
    return { uri: file.uri, withPhotos: false };
  }
}

/**
 * One flow at a time, from an export's start or the first delete confirm until it ends or is cancelled.
 * Any export failure (function, file or share sheet) shows one message, and a JSON-only fallback a
 * notice; `reauth` shows an Alert, since the local sign-out takes this screen away; other deletion
 * failures stay here with a message.
 */
export function usePrivacyActions(): { exporting: ExportAction; deleting: Action } {
  const { t } = useI18n();
  const { userId } = useAuth();
  const queue = useUploadQueue();
  const mounted = useMounted();
  const active = useRef(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<MessageKey | undefined>(undefined);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);
  const [exportNotice, setExportNotice] = useState<MessageKey | undefined>(undefined);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<MessageKey | undefined>(undefined);

  const runExport = useCallback(() => {
    if (active.current) return;
    active.current = true;
    setExportError(undefined);
    setExportNotice(undefined);
    setExportBusy(true);
    void (async () => {
      let failure: MessageKey | undefined;
      let notice: MessageKey | undefined;
      try {
        if (!(await Sharing.isAvailableAsync())) {
          failure = 'profile.privacy.shareUnavailable';
        } else {
          const outcome = await exportData();
          if (outcome.ok) {
            // Only the newest copy of the data stays in the cache directory.
            removeExports();
            const written = await writeExport(outcome.result, (done, total) => {
              if (mounted.current) setExportProgress({ done, total });
            });
            if (mounted.current) setExportProgress(null);
            await Sharing.shareAsync(written.uri, written.withPhotos ? ZIP_SHARE : JSON_SHARE);
            if (!written.withPhotos) notice = 'profile.privacy.exportNoPhotos';
          } else {
            failure = 'profile.privacy.exportError';
          }
        }
      } catch {
        failure = 'profile.privacy.exportError';
      }
      active.current = false;
      if (!mounted.current) return;
      setExportBusy(false);
      setExportProgress(null);
      const message = failure ?? notice;
      if (failure !== undefined) setExportError(failure);
      if (notice !== undefined) setExportNotice(notice);
      if (message !== undefined) announceForAccessibility(t(message));
    })();
  }, [t, mounted]);

  const remove = useCallback(async () => {
    if (userId === null) {
      active.current = false;
      return;
    }
    setDeleteError(undefined);
    setDeleteBusy(true);
    const result = await runDeletion(userId, queue);
    active.current = false;
    const message = deletionMessage(result);
    if (result === 'reauth' && message !== undefined) {
      // An app-wide Alert, since the local sign-out takes this screen away; never shown to another
      // account that signed in while the request was out.
      if (sessionStillFor(userId)) {
        Alert.alert(t(message));
        announceForAccessibility(t(message));
      }
      if (mounted.current) setDeleteBusy(false);
      return;
    }
    if (!mounted.current) return;
    setDeleteBusy(false);
    if (message !== undefined) {
      setDeleteError(message);
      announceForAccessibility(t(message));
    }
  }, [userId, queue, mounted, t]);

  const runDelete = useCallback(() => {
    if (active.current) return;
    active.current = true;
    const cancel = {
      text: t('profile.privacy.cancel'),
      style: 'cancel' as const,
      onPress: () => {
        active.current = false;
      },
    };
    let confirmed = false;
    Alert.alert(t('profile.privacy.deleteTitle'), t('profile.privacy.deleteMessage'), [
      cancel,
      {
        text: t('profile.privacy.deleteContinue'),
        onPress: () => {
          Alert.alert(t('profile.privacy.deleteConfirmTitle'), t('profile.privacy.deleteConfirmMessage'), [
            cancel,
            {
              text: t('profile.privacy.deleteForever'),
              style: 'destructive',
              onPress: () => {
                if (confirmed) return;
                confirmed = true;
                void remove();
              },
            },
          ]);
        },
      },
    ]);
  }, [t, remove]);

  return {
    exporting: { run: runExport, busy: exportBusy, error: exportError, progress: exportProgress, notice: exportNotice },
    deleting: { run: runDelete, busy: deleteBusy, error: deleteError },
  };
}
