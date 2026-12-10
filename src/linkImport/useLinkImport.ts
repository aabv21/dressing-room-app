// "Add from a store link"'s flow: the link checked on the phone, read by `import-link`, its photo kept
// in the cache until it's queued or the screen goes (docs/app.md#add-from-a-store-link-srclinkimport).
import { useCallback, useEffect, useRef, useState } from 'react';

import { checkLink, firstLink } from '../../supabase/functions/_shared/linkGuard.ts';
import type { GarmentDetails } from '../closet/garmentDetails';
import { useUploadQueue } from '../closet/UploadQueueProvider';
import { localDate } from '../lib/localDate';
import type { AiError } from '../outfits/aiClient';
import { importLink, type LinkFailure, type LinkProduct } from './linkImportClient';
import { deleteLinkPhoto, saveLinkPhoto } from './linkPhoto';
import { detailsFromProduct } from './productDetails';

/** `invalid`: not a link; `noLink`: a share without one; `photo`: the phone couldn't save the photo. */
export type LinkProblem = LinkFailure | AiError | 'invalid' | 'noLink' | 'photo';

export type LinkImportState =
  | { step: 'idle' }
  | { step: 'finding' }
  | { step: 'found'; product: LinkProduct; photoUri: string }
  | { step: 'failed'; problem: LinkProblem; product: LinkProduct | null };

/** Where the text came from: a shared text may hold a sentence around its link. */
export type LinkOrigin = 'typed' | 'shared';

export function useLinkImport(): {
  state: LinkImportState;
  find: (text: string, origin?: LinkOrigin) => Promise<void>;
  add: () => boolean;
  reset: () => void;
  /** The details a screenshot taken instead keeps: whatever the page did say. */
  fallbackDetails: GarmentDetails | null;
} {
  const { enqueue } = useUploadQueue();
  const [state, setState] = useState<LinkImportState>({ step: 'idle' });
  const photo = useRef<string | null>(null);
  const busy = useRef(false);
  const added = useRef(false);
  // Bumped by each find, a reset and leaving: an answer for an older one is dropped, its photo deleted.
  const generation = useRef(0);

  const discardPhoto = useCallback(() => {
    if (photo.current !== null) deleteLinkPhoto(photo.current);
    photo.current = null;
  }, []);

  useEffect(
    () => () => {
      generation.current += 1;
      discardPhoto();
    },
    [discardPhoto],
  );

  const find = useCallback(
    async (text: string, origin: LinkOrigin = 'typed') => {
      if (busy.current) return;
      const link = firstLink(text);
      if (link === null) {
        setState({ step: 'failed', problem: origin === 'shared' ? 'noLink' : 'invalid', product: null });
        return;
      }
      // The server refuses these too; checking here spends no use and no round trip.
      const checked = checkLink(link);
      if (!checked.ok) {
        setState({ step: 'failed', problem: checked.refusal === 'invalid' ? 'invalid' : 'blocked', product: null });
        return;
      }
      busy.current = true;
      added.current = false;
      generation.current += 1;
      const mine = generation.current;
      discardPhoto();
      setState({ step: 'finding' });
      try {
        const outcome = await importLink({ url: checked.url.href, date: localDate() });
        if (generation.current !== mine) return;
        if (!outcome.ok) {
          setState({ step: 'failed', problem: outcome.error, product: null });
        } else if (outcome.result.kind === 'failed') {
          setState({ step: 'failed', problem: outcome.result.reason, product: outcome.result.product });
        } else {
          const { product, image } = outcome.result;
          let saved: string;
          try {
            saved = await saveLinkPhoto(image);
          } catch {
            if (generation.current === mine) setState({ step: 'failed', problem: 'photo', product });
            return;
          }
          if (generation.current !== mine) {
            deleteLinkPhoto(saved);
            return;
          }
          photo.current = saved;
          setState({ step: 'found', product, photoUri: saved });
        }
      } finally {
        if (generation.current === mine) busy.current = false;
      }
    },
    [discardPhoto],
  );

  const add = useCallback((): boolean => {
    // Once queued, a second tap before the screen goes would queue the same garment again.
    if (state.step !== 'found' || added.current) return false;
    // The queue copies the photo into its own folder; a failed copy (already alerted) keeps it for another try.
    added.current = enqueue([state.photoUri], detailsFromProduct(state.product)) > 0;
    if (added.current) discardPhoto();
    return added.current;
  }, [enqueue, state, discardPhoto]);

  const reset = useCallback(() => {
    generation.current += 1;
    busy.current = false;
    added.current = false;
    discardPhoto();
    setState({ step: 'idle' });
  }, [discardPhoto]);

  const product = state.step === 'found' || state.step === 'failed' ? state.product : null;
  return { state, find, add, reset, fallbackDetails: product === null ? null : detailsFromProduct(product) };
}
