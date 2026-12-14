// The app's undo window, one length for every undo (a wear, a donation), with no other app import, so the
// challenge hook can hold a let-go completion for it.
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

export const UNDO_WINDOW_MS = 5000;
export const SCREEN_READER_UNDO_WINDOW_MS = 15000;

/** Whether a screen reader is on, kept current while mounted; false until the first answer. */
function useScreenReader(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let current = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((value) => {
      if (current) setEnabled(value);
    });
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setEnabled);
    return () => {
      current = false;
      subscription.remove();
    };
  }, []);
  return enabled;
}

/** The app's undo window right now (a wear here, a donation in Stats), so every undo lasts the same. */
export function useUndoWindowMs(): number {
  return useScreenReader() ? SCREEN_READER_UNDO_WINDOW_MS : UNDO_WINDOW_MS;
}
