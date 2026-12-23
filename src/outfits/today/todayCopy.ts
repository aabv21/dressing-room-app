// What Today says and offers when there is no outfit to show: an error's way out, or an empty list's cause.
import { router, type Href } from 'expo-router';
import { Camera, EyeOff, Layers, RotateCw, Shirt, WashingMachine } from 'lucide-react-native';

import type { useI18n } from '../../i18n';
import type { CtaAction } from '../../ui/AnchoredCta';
import type { AiError } from '../aiClient';
import type { NoOutfitCause } from '../noOutfitCause';

/**
 * The way out of an error. Over quota can't succeed again today and a missing piece won't come back
 * on a retry, so those lead to Build and the closet instead.
 */
export function errorAction(error: AiError, t: ReturnType<typeof useI18n>['t'], reload: () => void): CtaAction {
  if (error === 'over_quota') {
    return {
      label: t('today.buildOwn'),
      tone: 'commit',
      icon: Layers,
      onPress: () => {
        router.push('/build');
      },
    };
  }
  if (error === 'not_found' || error === 'incomplete') {
    return {
      label: t('today.tooSmall.cta'),
      tone: 'commit',
      icon: Shirt,
      onPress: () => {
        router.push('/closet');
      },
    };
  }
  return { label: t('today.retry'), tone: 'commit', icon: RotateCw, onPress: reload };
}

const NO_BASE_KEY = { top: 'today.noOutfit.noTop', bottom: 'today.noOutfit.noBottom', both: 'today.noOutfit.noBase' } as const;
const UNAVAILABLE_KEYS = {
  top: { message: 'today.noOutfit.topsUnavailable', action: 'today.noOutfit.seeTops' },
  bottom: { message: 'today.noOutfit.bottomsUnavailable', action: 'today.noOutfit.seeBottoms' },
  one_piece: { message: 'today.noOutfit.onePiecesUnavailable', action: 'today.noOutfit.seeOnePieces' },
} as const;

/** The sentence for an empty list's cause and the one action that can fix it (docs/app.md#outfits-srcoutfits). */
export function noOutfitCopy(cause: NoOutfitCause, t: ReturnType<typeof useI18n>['t']): { message: string; action: CtaAction } {
  const go = (label: string, href: Href, icon: CtaAction['icon']): CtaAction => ({
    label,
    tone: 'commit',
    ...(icon === undefined ? {} : { icon }),
    onPress: () => {
      router.push(href);
    },
  });
  const add = go(t('today.noOutfit.add'), '/camera', Camera);
  switch (cause.kind) {
    case 'no_shoes':
      return { message: t('today.noOutfit.noShoes'), action: add };
    case 'shoes_unavailable':
      return {
        message: t('today.noOutfit.shoesUnavailable'),
        action: go(t('today.noOutfit.seeShoes'), { pathname: '/closet', params: { slot: 'shoes' } }, Shirt),
      };
    case 'no_base': {
      const [only, ...rest] = cause.missing;
      return { message: t(NO_BASE_KEY[only === undefined || rest.length > 0 ? 'both' : only]), action: add };
    }
    case 'base_unavailable': {
      const keys = UNAVAILABLE_KEYS[cause.slot];
      return {
        message: t(keys.message),
        action: go(t(keys.action), { pathname: '/closet', params: { slot: cause.slot } }, Shirt),
      };
    }
    case 'all_excluded':
      return {
        message: t('today.noOutfit.allExcluded'),
        action: go(t('today.noOutfit.seeExcluded'), { pathname: '/closet', params: { show: 'excluded' } }, EyeOff),
      };
    case 'laundry':
      return { message: t('today.noOutfit.laundry'), action: go(t('today.noOutfit.laundryDay'), '/laundry', WashingMachine) };
  }
}
