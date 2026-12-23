// "Import a closet": pick the export, check it, show what it holds, import it, report
// (docs/app.md#account-privacy-srcaccount).

import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { useCloset } from '../closet/ClosetProvider';
import { useUploadQueue } from '../closet/UploadQueueProvider';
import type { MessageKey } from '../i18n';
import { supabase } from '../lib/supabase';
import { MANIFEST_NAME } from './archiveManifest';
import { decodeManifest, discardPicked, openPickedArchive } from './archiveFiles';
import { runImport, type ImportReport } from './closetImport';
import { parseManifest, previewCounts, type ImportPlan, type PreviewCounts } from './importManifest';
import { clearImportState, loadImportState, saveImportState } from './importState';
import { supabaseImportStore } from './importStore';
import { ARCHIVE_LIMITS, ArchiveDamagedError, openArchive, type Archive, type ArchiveError, type RandomAccess } from './zipReader';

export type ImportPhase =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'preview'; counts: PreviewCounts; invalid: number }
  | { kind: 'importing'; done: number; total: number }
  | { kind: 'done'; report: ImportReport }
  /** `canRetry`: the file is still open, and Import again resumes the same run. */
  | { kind: 'error'; message: MessageKey; canRetry: boolean };

// Android labels a ZIP one of these, depending on where it was saved; the reader checks the bytes anyway.
const PICKER_TYPES = ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'];

type Picked = { uri: string; source: RandomAccess & { close(): void } };

// One run at a time across screens: two would share the same kv id map.
let importRunning = false;
type Loaded = Picked & { archive: Archive; plan: ImportPlan; file: string };

const ARCHIVE_MESSAGES: Record<ArchiveError, MessageKey> = {
  notExport: 'import.error.notExport',
  unsupported: 'import.error.notExport',
  unsafeName: 'import.error.notExport',
  tooLarge: 'import.error.tooLarge',
  damaged: 'import.error.damaged',
};

/** The picked file read and checked, or the message saying why it can't be imported. */
async function load(picked: Picked): Promise<{ ok: true; loaded: Loaded } | { ok: false; message: MessageKey }> {
  const opened = await openArchive(picked.source);
  if (!opened.ok) return { ok: false, message: ARCHIVE_MESSAGES[opened.error] };
  const { archive } = opened;
  let manifest: unknown;
  try {
    manifest = JSON.parse(await decodeManifest((await archive.read(MANIFEST_NAME)) ?? new Uint8Array()));
  } catch (error) {
    return { ok: false, message: error instanceof ArchiveDamagedError ? 'import.error.damaged' : 'import.error.notExport' };
  }
  const parsed = parseManifest(manifest, new Set(archive.entries.keys()));
  if (!parsed.ok) return { ok: false, message: parsed.error === 'newerVersion' ? 'import.error.newerVersion' : 'import.error.notExport' };
  const entry = archive.entries.get(MANIFEST_NAME);
  // Names the file for its saved id map: the same export picked again resumes, another starts over.
  const file = `${(entry?.crc ?? 0).toString(16)}-${String(entry?.size ?? 0)}`;
  return { ok: true, loaded: { ...picked, archive, plan: parsed.plan, file } };
}

export function useClosetImport(): { phase: ImportPhase; choose: () => void; start: () => void; reset: () => void } {
  const { userId } = useAuth();
  const { enqueuePrepared } = useUploadQueue();
  const { refresh } = useCloset();
  const [phase, setPhase] = useState<ImportPhase>({ kind: 'idle' });
  const loaded = useRef<Loaded | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);

  /** Closes the picked file and deletes the picker's copy of it. */
  const release = useCallback((picked: Picked | null = loaded.current) => {
    if (picked === null) return;
    if (picked === loaded.current) loaded.current = null;
    picked.source.close();
    discardPicked(picked.uri);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      release();
    };
  }, [release]);

  const show = useCallback((next: ImportPhase) => {
    if (mounted.current) setPhase(next);
  }, []);

  const choose = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      let picked: Picked | null = null;
      let pickedUri: string | null = null;
      try {
        const result = await DocumentPicker.getDocumentAsync({ type: PICKER_TYPES, copyToCacheDirectory: true, multiple: false });
        const asset = result.canceled ? undefined : result.assets[0];
        if (asset === undefined) return;
        pickedUri = asset.uri;
        release();
        if (asset.size !== undefined && asset.size > ARCHIVE_LIMITS.maxArchiveBytes) {
          discardPicked(asset.uri);
          show({ kind: 'error', message: 'import.error.tooLarge', canRetry: false });
          return;
        }
        show({ kind: 'reading' });
        picked = { uri: asset.uri, source: openPickedArchive(asset.uri) };
        const outcome = await load(picked);
        if (!outcome.ok) {
          release(picked);
          show({ kind: 'error', message: outcome.message, canRetry: false });
          return;
        }
        loaded.current = outcome.loaded;
        if (!mounted.current) {
          release();
          return;
        }
        show({ kind: 'preview', counts: previewCounts(outcome.loaded.plan), invalid: outcome.loaded.plan.invalid });
      } catch {
        // The picker's copy goes on every failure, opened or not.
        if (picked !== null) release(picked);
        else if (pickedUri !== null) discardPicked(pickedUri);
        show({ kind: 'error', message: 'import.error.notExport', canRetry: false });
      } finally {
        busy.current = false;
      }
    })();
  }, [release, show]);

  const start = useCallback(() => {
    const current = loaded.current;
    if (current === null || userId === null || busy.current) return;
    if (importRunning) {
      show({ kind: 'error', message: 'import.error.running', canRetry: true });
      return;
    }
    busy.current = true;
    importRunning = true;
    show({ kind: 'importing', done: 0, total: 0 });
    void (async () => {
      const result = await runImport(current.plan, current.file, {
        store: supabaseImportStore(supabase, userId),
        userId,
        readPhoto: async (entry) => {
          const bytes = await current.archive.read(entry);
          return bytes === null ? null : new Uint8Array(bytes);
        },
        queueGarmentPhoto: enqueuePrepared,
        loadState: () => loadImportState(userId, current.file),
        saveState: (state) => {
          saveImportState(userId, state);
        },
        clearState: () => {
          clearImportState(userId);
        },
        newId: () => Crypto.randomUUID(),
        today: new Date().toISOString().slice(0, 10),
        onProgress: (done, total) => {
          show({ kind: 'importing', done, total });
        },
      }).finally(() => {
        importRunning = false;
      });
      busy.current = false;
      if (result.ok) {
        release(current);
        show({ kind: 'done', report: result.report });
        void refresh();
        return;
      }
      show({ kind: 'error', message: result.error === 'network' ? 'import.error.network' : 'import.error.unknown', canRetry: true });
    })();
  }, [userId, enqueuePrepared, refresh, release, show]);

  const reset = useCallback(() => {
    if (busy.current) return;
    release();
    show({ kind: 'idle' });
  }, [release, show]);

  return { phase, choose, start, reset };
}
