// What is in the laundry, and which of it a wear moved there (docs/app.md#the-closet-srccloset).
import { isActive } from './closetSelectors';
import type { Garment } from './garmentRepository';

/** The active garments in the laundry, in closet order. */
export function laundryGarments(garments: readonly Garment[]): Garment[] {
  return garments.filter((g) => isActive(g) && g.status === 'laundry');
}

/**
 * The laundry garments a wear moved there on its own (the server records the wear). A row read before
 * the column existed has no marker at all, which isn't a move.
 */
export function autoMovedGarments(garments: readonly Garment[]): Garment[] {
  return laundryGarments(garments).filter((g) => typeof g.laundry_wear_id === 'string');
}
