// What another app shared to Dressing Room through Android's share sheet (docs/app.md#the-share-sheet-srcshare),
// checked before the app acts on it. Always none on iOS until it has a share extension.
import ShareIntent from '../../modules/share-intent';
import { isRecord } from '../../supabase/functions/_shared/guards.ts';

export type IncomingShare = { kind: 'text'; text: string } | { kind: 'image'; uri: string };

/** The module's own cap: a link inside a sentence, never a pasted page. */
export const SHARED_TEXT_MAX = 2_000;

function shareOf(value: unknown): IncomingShare | null {
  if (!isRecord(value)) return null;
  if (value.kind === 'text' && typeof value.text === 'string' && value.text.trim() !== '') {
    return { kind: 'text', text: value.text.slice(0, SHARED_TEXT_MAX) };
  }
  // The module copies a shared image into the app's cache; anything else isn't its answer.
  if (value.kind === 'image' && typeof value.uri === 'string' && value.uri.startsWith('file://')) {
    return { kind: 'image', uri: value.uri };
  }
  return null;
}

/** The pending share, once; null without one, without the module, or when it can't be read. */
export async function takeIncomingShare(): Promise<IncomingShare | null> {
  if (ShareIntent === null) return null;
  try {
    return shareOf(await ShareIntent.takePendingShare());
  } catch {
    return null;
  }
}

/** Calls `listener` whenever a share reaches the running app; answers the unsubscribe. */
export function addShareListener(listener: () => void): () => void {
  if (ShareIntent === null) return () => undefined;
  const subscription = ShareIntent.addListener('onShare', listener);
  return () => {
    subscription.remove();
  };
}
