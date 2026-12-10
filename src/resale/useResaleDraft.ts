// "Sell it"'s draft: asked for once per tap, then the user's to edit; nothing outlives the screen.
import { useCallback, useRef, useState } from 'react';

import type { Garment } from '../closet/garmentRepository';
import { useI18n } from '../i18n';
import { localDate } from '../lib/localDate';
import type { AiError } from '../outfits/aiClient';
import { announceForAccessibility } from '../ui/a11y';
import { listingText, type Listing } from './listingText';
import { draftListing } from './resaleClient';

export type DraftState = { step: 'idle' } | { step: 'drafting' } | { step: 'drafted'; listing: Listing } | { step: 'failed'; error: AiError };

export function useResaleDraft(): {
  state: DraftState;
  draft: (garment: Garment) => Promise<void>;
  edit: (change: Partial<Listing>) => void;
} {
  const { t, locale } = useI18n();
  const [state, setState] = useState<DraftState>({ step: 'idle' });
  // The ref locks a second tap before the drafting state renders: each call spends a use.
  const busy = useRef(false);

  const draft = useCallback(
    async (garment: Garment) => {
      if (busy.current) return;
      busy.current = true;
      setState({ step: 'drafting' });
      const outcome = await draftListing({ garmentId: garment.id, date: localDate(), language: locale });
      busy.current = false;
      setState(outcome.ok ? { step: 'drafted', listing: listingText(outcome.result, garment, t) } : { step: 'failed', error: outcome.error });
      announceForAccessibility(outcome.ok ? t('sell.ready') : t(`sell.error.${outcome.error}`));
    },
    [locale, t],
  );

  const edit = useCallback((change: Partial<Listing>) => {
    setState((current) => (current.step === 'drafted' ? { ...current, listing: { ...current.listing, ...change } } : current));
  }, []);

  return { state, draft, edit };
}
