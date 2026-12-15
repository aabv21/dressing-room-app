import { isCompleteOutfit } from '../../supabase/functions/_shared/outfitRules.ts';
import type { MessageKey } from '../i18n';
import { localDate } from '../lib/localDate';
import { GARMENT_FIELDS, slotOf, type GarmentCategory, type GarmentColor, type GarmentField, type Slot } from './catalog';
import type { GridItem } from './ClosetGrid';
import type { Garment } from './garmentRepository';

/** Pure derivations of the closet's garment list for the Closet and Review screens. */

/** Whether suggestions may use the garment: a row cached by an older build has no `suggest`, which counts as on. */
export function isSuggestable(garment: { suggest?: boolean | undefined }): boolean {
  return garment.suggest !== false;
}

/** A donated garment has left the active closet: no grid, counts, goal or review (its wears stay in the history). */
export function isActive(g: Garment): boolean {
  return g.status !== 'donated';
}

/** A donated garment the user marked sold; a row cached by an older build has no `sold`. */
export function isSold(g: { status: Garment['status']; sold?: boolean | undefined }): boolean {
  return g.status === 'donated' && g.sold === true;
}

/**
 * What donating or selling changes in the local row until the server's arrives: the recap and the let-go
 * challenge read the day a piece left the closet from `left_at`, and the closet's next refresh may fail.
 */
export function donatedLocally(): Pick<Garment, 'status' | 'updated_at' | 'left_at'> {
  const now = new Date().toISOString();
  return { status: 'donated', updated_at: now, left_at: now };
}

/**
 * The local day a donated or sold piece left the closet (`left_at`, the server's stamp); null while active.
 * A row cached by an older build has no `left_at`, so its last change stands in.
 */
export function leftClosetOn(g: Garment): string | null {
  return isActive(g) ? null : localDate(new Date(g.left_at ?? g.updated_at));
}

/** Stats' Donated card: the garments `isActive` leaves out, in closet order. */
export function donatedGarments(garments: readonly Garment[]): Garment[] {
  return garments.filter((g) => !isActive(g));
}

/** How many colors of a garment count (Stats' color shares and the Items color filter agree). */
export const COUNTED_COLORS = 3;

/** Stats' "Your colors" tap: the color (or "Other") the Items grid is filtered to, and the colors it stands for. */
export type ColorFilter = { id: GarmentColor | 'other'; colors: readonly GarmentColor[] };

/** Whether one of the garment's first `COUNTED_COLORS` colors is in `colors`. */
export function hasAnyColor(g: Garment, colors: ReadonlySet<GarmentColor>): boolean {
  return g.colors.slice(0, COUNTED_COLORS).some((color) => colors.has(color));
}

const STALE_PENDING_MS = 10 * 60 * 1000;

type Translate = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

/** Still `pending` more than 10 minutes after upload: the extraction is treated as failed. */
export function isStalePending(g: Garment, now: number): boolean {
  return g.extraction_status === 'pending' && now - Date.parse(g.created_at) > STALE_PENDING_MS;
}

/**
 * Whether polling should keep waiting on this garment's extraction. A reviewed garment never is:
 * the server skips the write-back once the user has saved a review.
 */
export function isLivePending(g: Garment, now: number): boolean {
  return g.extraction_status === 'pending' && g.reviewed_at === null && !isStalePending(g, now);
}

/** Unreviewed garments whose extraction has finished (or given up), oldest first. */
export function reviewQueue(garments: readonly Garment[], now: number): Garment[] {
  return garments
    .filter((g) => isActive(g) && g.reviewed_at === null && !isLivePending(g, now))
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

/** The fields review always needs a value for; category is also required to confirm. */
const BASIC_FIELDS: ReadonlySet<GarmentField> = new Set(['category', 'colors', 'formality', 'seasons']);

function isEmptyBasic(g: Garment, field: GarmentField): boolean {
  switch (field) {
    case 'category':
      return g.category === null;
    case 'colors':
      return g.colors.length === 0;
    case 'formality':
      return g.formality === null;
    case 'seasons':
      return g.seasons.length === 0;
    default:
      return false;
  }
}

/**
 * The fields review asks about, in field order: the ones the AI was unsure of plus any empty basic
 * (category, colors, formality, seasons). When the AI never read the photo (failed, over quota or
 * stale pending), the basics are always asked.
 */
export function fieldsToAsk(g: Garment, now: number): GarmentField[] {
  const unread = g.extraction_status === 'failed' || g.extraction_status === 'over_quota' || isStalePending(g, now);
  return GARMENT_FIELDS.filter(
    (field) => g.uncertain_fields.includes(field) || (BASIC_FIELDS.has(field) && (unread || isEmptyBasic(g, field))),
  );
}

/** The garments in `queue` the AI was sure of: nothing to ask and a category, in queue order. */
export function sureGarments(queue: readonly Garment[], now: number): Garment[] {
  return queue.filter((g) => g.category !== null && fieldsToAsk(g, now).length === 0);
}

export type FirstOutfitProgress = { top: boolean; bottom: boolean; onePiece: boolean; shoes: boolean; complete: boolean };

/** Which slots of a first outfit the active closet already covers: (top + bottom, or a one-piece) plus shoes. */
export function firstOutfitProgress(garments: readonly Garment[]): FirstOutfitProgress {
  const slots = new Set(garments.flatMap((g) => (isActive(g) && g.category !== null ? [slotOf(g.category)] : [])));
  const top = slots.has('top');
  const bottom = slots.has('bottom');
  const onePiece = slots.has('one_piece');
  const shoes = slots.has('shoes');
  return { top, bottom, onePiece, shoes, complete: isCompleteOutfit([...slots]) };
}

/** Active garments per slot; slots with none are absent, and uncategorized garments aren't counted. */
export function slotCounts(garments: readonly Garment[]): Partial<Record<Slot, number>> {
  const counts = new Map<Slot, number>();
  for (const g of garments) {
    if (g.category !== null && isActive(g)) {
      const slot = slotOf(g.category);
      counts.set(slot, (counts.get(slot) ?? 0) + 1);
    }
  }
  return Object.fromEntries(counts);
}

/** Active garments per category within `slot` (every slot for `'all'`), for Items' category chips. */
export function categoryCounts(garments: readonly Garment[], slot: Slot | 'all'): Map<GarmentCategory, number> {
  const counts = new Map<GarmentCategory, number>();
  for (const g of garments) {
    if (g.category !== null && isActive(g) && (slot === 'all' || slotOf(g.category) === slot)) {
      counts.set(g.category, (counts.get(g.category) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Grid cells for the active garments in `filter` (`'all'` keeps uncategorized ones), `category` and
 * `colors` when given. The cache key changes only with `photo_version`, so a re-signed URL still hits
 * expo-image's disk cache and a replaced photo never shows the old one.
 */
export function toGridItems(
  garments: readonly Garment[],
  thumbUrls: ReadonlyMap<string, string>,
  filter: Slot | 'all',
  t: Translate,
  colors?: ReadonlySet<GarmentColor>,
  category?: GarmentCategory,
  /** A household member's name, for a piece they borrowed ("With Bea"). */
  borrowerName?: (userId: string) => string | null,
): GridItem[] {
  const items: GridItem[] = [];
  for (const g of garments) {
    if (!isActive(g) || (category !== undefined && g.category !== category)) {
      continue;
    }
    if (filter !== 'all' && (g.category === null || slotOf(g.category) !== filter)) {
      continue;
    }
    if (colors !== undefined && !hasAnyColor(g, colors)) {
      continue;
    }
    const item: GridItem = {
      id: g.id,
      thumbUri: thumbUrls.get(g.id) ?? '',
      cacheKey: `${g.id}:thumb:${String(g.photo_version)}`,
      wearCount: g.wear_count,
      label: g.category === null ? t('garment.unnamed') : t(`garment.category.${g.category}`),
    };
    const borrower = g.status === 'lent' && g.lent_to !== null && borrowerName !== undefined ? borrowerName(g.lent_to) : null;
    if (borrower !== null) {
      item.badge = t('family.lentTo', { name: borrower });
    } else if (g.status !== 'available') {
      item.badge = t(`garment.status.${g.status}`);
    }
    items.push(item);
  }
  return items;
}
