// Mounted while signed in and onboarded: a share from another app opens the add flow, where it waits
// for a tap: a link on "Add from a store link", an image on its preview. A share made signed out waits too.
import { router } from 'expo-router';
import { useEffect } from 'react';

import { heldShareKind, holdShare } from './heldShare';
import { addShareListener, takeIncomingShare } from './incomingShare';

// One read across mounts: taking a share consumes it in the module, so a remount mid-read (a sign-in
// settling, dev's double effects) waits for the same read instead of losing what it returns. A share
// announced mid-read may have come after the module answered, so the read runs once more.
let reading: Promise<void> | null = null;
let again = false;

/** Read through a function: `receive` sets it while a read awaits, which the loop's narrowing can't see. */
const askedAgain = (): boolean => again;

async function readUntilSettled(): Promise<void> {
  for (;;) {
    again = false;
    const share = await takeIncomingShare();
    if (share !== null) holdShare(share);
    if (!askedAgain()) return;
  }
}

function receive(): Promise<void> {
  if (reading !== null) {
    again = true;
    return reading;
  }
  reading = readUntilSettled().finally(() => {
    reading = null;
  });
  return reading;
}

function openHeld(): void {
  const kind = heldShareKind();
  if (kind === 'text') router.push('/add-link');
  else if (kind === 'image') router.push('/add-shared');
}

export function ShareIntentSync(): null {
  useEffect(() => {
    let active = true;
    const deliver = (): void => {
      void receive().then(() => {
        if (active) openHeld();
      });
    };
    // A share that launched the app arrived before this listener existed.
    deliver();
    const stop = addShareListener(deliver);
    return () => {
      active = false;
      stop();
    };
  }, []);

  return null;
}
