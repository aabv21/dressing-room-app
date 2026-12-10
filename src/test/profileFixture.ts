import type { Profile } from '../profile/profileRepository';

/** The laundry columns, and the time zone a wash's day is read in, as a new profile row has them. */
export const LAUNDRY_DEFAULTS = {
  laundry_auto: true,
  wash_after_top: 2,
  wash_after_bottom: 4,
  wash_after_one_piece: 2,
  wash_after_outerwear: 8,
  wash_after_shoes: null,
  wash_after_bag: null,
  wash_after_headwear: null,
  wash_after_accessory: null,
  timezone: null,
} as const satisfies Partial<Profile>;
