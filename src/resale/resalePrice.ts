// The suggested resale price (docs/app.md#resale-srcresale): computed here from what the user paid, so
// no price goes to the model or comes from it.
import { priceOf } from '../closet/price';

const LOW = 0.3;
const HIGH = 0.5;

/** Two significant figures: a listing asks 65,000, not 64,950. */
const rounded = (amount: number): number => Number(amount.toPrecision(2));

/** 30 to 50% of the stored price in its own currency; null without one, or for a gift priced 0. */
export function resalePriceRange(garment: Parameters<typeof priceOf>[0]): { low: number; high: number; currency: string } | null {
  const priced = priceOf(garment);
  if (priced === null || priced.price <= 0) return null;
  return { low: rounded(priced.price * LOW), high: rounded(priced.price * HIGH), currency: priced.currency };
}
