// Writes the home-screen widget's snapshot and the thumbnail copies it shows, one change at a time; a clear
// overtakes a publish still running (docs/app.md#home-screen-widget-srcwidget).
import { Directory, File } from 'expo-file-system';
import { widgetsDirectory } from 'expo-widgets';

import { appLocale, type Locale } from '../i18n';
import type { WeatherSummary } from '../outfits/types';
import { outfitWidget } from './OutfitWidget.android';
import { emptySnapshot, outfitSnapshot, widgetPieces, type WidgetPiece } from './widgetSnapshot';

/** A piece of today's outfit, with what its thumbnail copy needs: the signed URL and the photo's version. */
export type PublishPiece = Omit<WidgetPiece, 'photoUri'> & { id: string; photoVersion: number; thumbUrl: string | undefined };

export type PublishInput = { day: string; locale: Locale; pieces: readonly PublishPiece[]; weather: WeatherSummary | null; worn: boolean };

// The copies' folder inside the one expo-widgets shares with the widget's process.
const photosFolder = (): Directory => new Directory(widgetsDirectory, 'outfit');

// Bumped by a clear: a publish that started earlier sees it and writes nothing.
let generation = 0;
let queue: Promise<void> = Promise.resolve();

function enqueue(step: () => Promise<void>): Promise<void> {
  queue = queue.then(step).catch(() => undefined);
  return queue;
}

function attempt(step: () => void): void {
  try {
    step();
  } catch {
    // Best effort: the widget keeps what it had, and the next write tries again.
  }
}

/** The piece's copy, named by its photo's version so a replaced photo is fetched again; null when there's none. */
async function copyPhoto(folder: Directory, piece: PublishPiece): Promise<string | null> {
  const name = `${piece.id}-${String(piece.photoVersion)}.webp`;
  const copy = new File(folder, name);
  if (copy.exists) return copy.uri;
  if (piece.thumbUrl === undefined) return null;
  try {
    // Under another name until it's whole, so a download cut off by the app closing never shows as a copy.
    const part = await File.downloadFileAsync(piece.thumbUrl, new File(folder, `${name}.part`), { idempotent: true });
    part.rename(name);
    return part.uri;
  } catch {
    return null;
  }
}

/** Shows today's outfit on the widget; never throws. */
export function publishOutfitWidget(input: PublishInput): Promise<void> {
  const ticket = generation;
  return enqueue(async () => {
    if (ticket !== generation) return;
    const folder = photosFolder();
    if (!folder.exists) folder.create({ intermediates: true });
    const pieces: WidgetPiece[] = [];
    for (const piece of widgetPieces(input.pieces)) pieces.push({ ...piece, photoUri: await copyPhoto(folder, piece) });
    // A clear came in meanwhile: its own step, queued after this one, deletes what was copied.
    if (ticket !== generation) return;
    attempt(() => {
      outfitWidget.updateSnapshot(outfitSnapshot({ ...input, pieces }));
    });
    const shown = new Set(pieces.flatMap((piece) => (piece.photoUri === null ? [] : [piece.photoUri.slice(piece.photoUri.lastIndexOf('/') + 1)])));
    for (const entry of folder.list()) {
      if (entry instanceof File && !shown.has(entry.name)) attempt(() => {
        entry.delete();
      });
    }
  });
}

/** The empty state in the app's language, and no copy left: a sign-out or a deleted account; never throws. */
export function clearOutfitWidget(): Promise<void> {
  generation += 1;
  return enqueue(() => {
    attempt(() => {
      outfitWidget.updateSnapshot(emptySnapshot(appLocale()));
    });
    attempt(() => {
      const folder = photosFolder();
      if (folder.exists) folder.delete();
    });
    return Promise.resolve();
  });
}
