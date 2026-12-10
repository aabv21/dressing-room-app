// The columns a queued photo may carry into its garment's insert: a store link's, or a bought wishlist item's
// (docs/app.md#the-upload-queue-srcclosetupload). Checked against the columns' own rules.
import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import { savedAttributesFrom, type SavedAttributes } from '../../supabase/functions/_shared/savedAttributes.ts';

export type GarmentDetails = {
  price: number | null;
  currency: string | null;
  brand: string | null;
  notes: string | null;
  /** Already read by the check: a garment inserted with them skips the extraction. */
  attributes: SavedAttributes | null;
};

/** `numeric(10,2)`'s ceiling. Here, not in `price.ts`, so the upload queue's insert loads no native module. */
export const MAX_PRICE = 99_999_999.99;

/** `garments_brand_check` and `garments_notes_check`. */
export const BRAND_MAX = 60;
export const NOTES_MAX = 500;

const CURRENCY = /^[A-Z]{3}$/;

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' || Array.from(trimmed).length > max ? null : trimmed;
}

/** Details as the columns take them: a price only with its currency (`garments_price_currency_check`); null when none is left. */
export function detailsOf(value: unknown): GarmentDetails | null {
  if (!isRecord(value)) return null;
  const { price, currency } = value;
  const priced =
    typeof price === 'number' && Number.isFinite(price) && price >= 0 && price <= MAX_PRICE && typeof currency === 'string' && CURRENCY.test(currency);
  const details: GarmentDetails = {
    price: priced ? price : null,
    currency: priced ? currency : null,
    brand: text(value.brand, BRAND_MAX),
    notes: text(value.notes, NOTES_MAX),
    attributes: savedAttributesFrom(value.attributes),
  };
  return Object.values(details).every((field) => field === null) ? null : details;
}

/** A queued row's stored JSON; anything this version can't read loses the details, never the photo. */
export function parseStoredDetails(stored: string | null): GarmentDetails | null {
  if (stored === null || stored === '') return null;
  try {
    return detailsOf(JSON.parse(stored));
  } catch {
    return null;
  }
}

/** Only the columns that hold a value, for the garment's insert. */
export function insertableDetails(
  details: GarmentDetails | null,
): { price?: number; currency?: string; brand?: string; notes?: string } & Partial<SavedAttributes> {
  if (details === null) return {};
  return {
    ...(details.price === null || details.currency === null ? {} : { price: details.price, currency: details.currency }),
    ...(details.brand === null ? {} : { brand: details.brand }),
    ...(details.notes === null ? {} : { notes: details.notes }),
    ...details.attributes,
  };
}
