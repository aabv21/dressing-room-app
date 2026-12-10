// Build's links: a past day to log (`?logFor=`) and an outfit to adjust (`?ids=&occasion=&saved=`),
// validated before they touch the picks (docs/app.md#outfits-srcoutfits).
import { UUID } from '../../supabase/functions/_shared/guards.ts';
import { OCCASIONS, type Occasion } from '../closet/catalog';
import type { Garment } from '../closet/garmentRepository';
import { addDays } from '../stats/periods';
import { selectGarment, selectionIds, type BuildSelection } from './buildSelection';

/** How far back the Diary logs a past day; today is logged on Today, Rate, Saved and Planned. */
export const PAST_DAYS = 30;

type Param = string | string[] | undefined;

const first = (raw: Param): string | undefined => (Array.isArray(raw) ? raw[0] : raw);

/** The days a past day can be, yesterday first. */
export function pastDays(today: string): string[] {
  return Array.from({ length: PAST_DAYS }, (_, n) => addDays(today, -(n + 1)));
}

/** The link's day when it's one of `pastDays(today)`; null otherwise (an old link logs nothing). */
export function parseLogFor(raw: Param, today: string): string | null {
  const day = first(raw);
  return day !== undefined && pastDays(today).includes(day) ? day : null;
}

export type OutfitLink = {
  /** The distinct well-formed ids, in the link's order. */
  ids: string[];
  /** Malformed ids left out, which the "left out" note counts too. */
  skipped: number;
  occasion: Occasion | null;
  /** The saved outfit it came from: Rate then offers "Save changes". */
  savedId: string | null;
};

/** Null when the link has no ids at all. */
export function parseOutfitLink(params: { ids?: Param; occasion?: Param; saved?: Param }): OutfitLink | null {
  const raw = first(params.ids);
  if (raw === undefined) return null;
  const distinct = [...new Set(raw.split(',').map((id) => id.trim()))].filter((id) => id !== '');
  const ids = distinct.filter((id) => UUID.test(id));
  const occasion = OCCASIONS.find((value) => value === first(params.occasion)) ?? null;
  const saved = first(params.saved);
  return { ids, skipped: distinct.length - ids.length, occasion, savedId: saved !== undefined && UUID.test(saved) ? saved : null };
}

/** The link's pieces placed in their slots; `dropped` counts those not in `usable` or bumped by a later one. */
export function prefillSelection(ids: readonly string[], usable: ReadonlyMap<string, Garment>): { selection: BuildSelection; dropped: number } {
  let selection: BuildSelection = {};
  for (const id of ids) {
    const piece = usable.get(id);
    if (piece !== undefined) selection = selectGarment(selection, piece);
  }
  return { selection, dropped: ids.length - selectionIds(selection).length };
}

/** "Edit in Build": `link` stamps each tap, so opening the same outfit again starts over from it. */
export function buildLink(
  outfit: { garmentIds: readonly string[]; occasion: Occasion | null; savedId?: string | null },
  now: number = Date.now(),
): { pathname: '/build'; params: Record<string, string> } {
  return {
    pathname: '/build',
    params: {
      ids: outfit.garmentIds.join(','),
      ...(outfit.occasion === null ? {} : { occasion: outfit.occasion }),
      ...(outfit.savedId === undefined || outfit.savedId === null ? {} : { saved: outfit.savedId }),
      link: String(now),
    },
  };
}
