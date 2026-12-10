import type { Profile } from '../profile/profileRepository';

/** The laundry columns as a new profile row has them (the migration's column defaults). */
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
} as const satisfies Partial<Profile>;
