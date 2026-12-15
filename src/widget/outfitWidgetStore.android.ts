// Writes the home-screen widget's snapshot and the thumbnail copies it shows, for the signed-in account only, one
// change at a time; a clear overtakes a publish still running (docs/app.md#home-screen-widget-srcwidget).
import { Directory, File } from 'expo-file-system';

import { appLocale, type Locale } from '../i18n';
import type { WeatherSummary } from '../outfits/types';
import type { OutfitWidgetProps } from './widgetProps';
import { emptySnapshot, outfitSnapshot, widgetPieces, type WidgetPiece } from './widgetSnapshot';

/** A piece of today's outfit, with what its thumbnail copy needs: the signed URL and the photo's version. */
export type PublishPiece = Omit<WidgetPiece, 'photoUri'> & { id: string; photoVersion: number; thumbUrl: string | undefined };

/** No piece at all shows the empty state: Today settled with no outfit. */
export type PublishInput = {
  userId: string;
  day: string;
  locale: Locale;
  pieces: readonly PublishPiece[];
  weather: WeatherSummary | null;
  worn: boolean;
};

type WidgetNative = { updateSnapshot: (props: OutfitWidgetProps) => void; folder: Directory };

// Loaded on first use, never at import: the root layout imports this store, so a native module that fails to
// load (an older dev client, a broken build) costs the widget, not the app's launch. Undefined until tried.
let loaded: WidgetNative | null | undefined;

function loadWidget(): WidgetNative | null {
  if (loaded !== undefined) return loaded;
  try {
    // A require runs the module (and its native lookups) only now; Jest can't mock a dynamic import here.
    const layout = require('./OutfitWidget.android') as typeof import('./OutfitWidget.android');
    const widgets = require('expo-widgets') as typeof import('expo-widgets');
    loaded = {
      updateSnapshot: (props) => {
        layout.outfitWidget.updateSnapshot(props);
      },
      // The copies' folder inside the one expo-widgets shares with the widget's process.
      folder: new Directory(widgets.widgetsDirectory, 'outfit'),
    };
  } catch {
    loaded = null;
  }
  return loaded;
}

// The account whose outfit may be shown, set at sign-in; a clear unsets it. A clear also bumps the generation,
// so a publish that started earlier writes nothing, even for the same account signing in again.
let armedUser: string | null = null;
let generation = 0;
let queue: Promise<void> = Promise.resolve();

function enqueue(step: () => Promise<void>): Promise<void> {
  queue = queue.then(step).catch(() => undefined);
  return queue;
}

/** Whether `step` ran without throwing; a failure keeps what the widget had, and the next write tries again. */
function attempt(step: () => void): boolean {
  try {
    step();
    return true;
  } catch {
    return false;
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

function removeCopiesExcept(folder: Directory, keep: ReadonlySet<string>): void {
  if (!folder.exists) return;
  for (const entry of folder.list()) {
    if (entry instanceof File && !keep.has(entry.name)) {
      attempt(() => {
        entry.delete();
      });
    }
  }
}

/** The account whose outfits the widget may show from now on (a sign-in). */
export function armOutfitWidget(userId: string): void {
  armedUser = userId;
}

/** Shows today's outfit, or the empty state for no piece; dropped for any account but the armed one. Never throws. */
export function publishOutfitWidget(input: PublishInput): Promise<void> {
  const ticket = generation;
  const current = (): boolean => ticket === generation && armedUser === input.userId;
  if (!current()) return Promise.resolve();
  return enqueue(async () => {
    const widget = loadWidget();
    if (widget === null || !current()) return;
    const { folder } = widget;
    if (!folder.exists) folder.create({ intermediates: true });
    const pieces: WidgetPiece[] = [];
    const shown = new Set<string>();
    for (const piece of widgetPieces(input.pieces)) {
      const photoUri = await copyPhoto(folder, piece);
      if (photoUri !== null) shown.add(`${piece.id}-${String(piece.photoVersion)}.webp`);
      pieces.push({ ...piece, photoUri });
    }
    // A clear or another account came in meanwhile: the clear deletes what was copied, in its own queued step.
    if (!current()) return;
    const props = pieces.length === 0 ? emptySnapshot(input.locale) : outfitSnapshot({ ...input, pieces });
    // The copies go only once the widget no longer points at them.
    if (attempt(() => {
      widget.updateSnapshot(props);
    })) {
      removeCopiesExcept(folder, shown);
    }
  });
}

/**
 * The empty state in the app's language and no copy left: a sign-out, another account or a deleted one. The
 * snapshot is written at once, without waiting for a download in flight; the folder goes after it. Never throws.
 */
export function clearOutfitWidget(): Promise<void> {
  generation += 1;
  armedUser = null;
  const widget = loadWidget();
  if (widget === null) return Promise.resolve();
  attempt(() => {
    widget.updateSnapshot(emptySnapshot(appLocale()));
  });
  void enqueue(() => {
    attempt(() => {
      if (widget.folder.exists) widget.folder.delete();
    });
    return Promise.resolve();
  });
  return Promise.resolve();
}
