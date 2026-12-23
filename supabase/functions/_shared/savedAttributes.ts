// A saved check's attributes read back as catalog values (docs/database.md#publicwishlist_items): by
// `buy-check` from its row, and by the app's upload queue from its stored JSON.

import {
  GARMENT_CATEGORIES,
  GARMENT_COLORS,
  GARMENT_FITS,
  GARMENT_MATERIALS,
  GARMENT_PATTERNS,
  type GarmentCategory,
  OCCASIONS,
  SEASONS,
} from './catalog.ts';
import { FORMALITY_LEVELS, type GarmentAttributes, MAX_COLORS, WARMTH_LEVELS } from './extraction.ts';
import { isRecord } from './guards.ts';

export type SavedAttributes = GarmentAttributes & { category: GarmentCategory };

/** `wishlist_items`' attribute columns, for a PostgREST `select`. */
export const ATTRIBUTE_COLUMNS = 'category,colors,pattern,material,formality,seasons,warmth,fit,occasions';

/** Undefined when `value` is neither null nor in `allowed`. */
function oneOrNull<T extends string | number>(allowed: readonly T[], value: unknown): T | null | undefined {
  return value === null ? null : allowed.find((candidate) => candidate === value);
}

/** Undefined unless every entry is in `allowed`. */
function every<T extends string>(allowed: readonly T[], value: unknown): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const members = (value as unknown[]).flatMap((entry) => allowed.find((candidate) => candidate === entry) ?? []);
  return members.length === value.length ? members : undefined;
}

/** A garment's attribute columns, all or nothing, with the category allowed to be null (never read). */
export function garmentAttributesFrom(value: unknown): (GarmentAttributes & { category: GarmentCategory | null }) | null {
  if (!isRecord(value)) return null;
  const category = oneOrNull(GARMENT_CATEGORIES, value.category);
  const colors = every(GARMENT_COLORS, value.colors);
  const pattern = oneOrNull(GARMENT_PATTERNS, value.pattern);
  const material = oneOrNull(GARMENT_MATERIALS, value.material);
  const formality = oneOrNull(FORMALITY_LEVELS, value.formality);
  const seasons = every(SEASONS, value.seasons);
  const warmth = oneOrNull(WARMTH_LEVELS, value.warmth);
  const fit = oneOrNull(GARMENT_FITS, value.fit);
  const occasions = every(OCCASIONS, value.occasions);
  if (category === undefined || colors === undefined || colors.length > MAX_COLORS || pattern === undefined || material === undefined) return null;
  if (formality === undefined || seasons === undefined || warmth === undefined || fit === undefined || occasions === undefined) return null;
  return { category, colors, pattern, material, formality, seasons, warmth, fit, occasions };
}

/** All or nothing: null when any field is missing or outside the catalog, so no half-read piece is compared or inserted. */
export function savedAttributesFrom(value: unknown): SavedAttributes | null {
  const attributes = garmentAttributesFrom(value);
  return attributes === null || attributes.category === null ? null : { ...attributes, category: attributes.category };
}
