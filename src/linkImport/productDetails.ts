// What a store link prefills on the new garment (docs/app.md#add-from-a-store-link-srclinkimport): the
// name goes in the notes, since garments have no name column; the link itself is never kept.
import { detailsOf, type GarmentDetails } from '../closet/garmentDetails';
import type { LinkProduct } from './linkImportClient';

export function detailsFromProduct(product: LinkProduct): GarmentDetails | null {
  const notes = product.name === undefined ? null : product.color === undefined ? product.name : `${product.name} · ${product.color}`;
  return detailsOf({ price: product.price, currency: product.currency, brand: product.brand, notes });
}
