// An export's `manifest.json` read back for an import. The file is untrusted: each row is read field by
// field against the columns' own rules, and a row that fails any is dropped and counted (docs/red-team.md#closet-import).

import { MAX_OUTFIT_PIECES, MIN_OUTFIT_PIECES, OCCASIONS, type Occasion } from '../../supabase/functions/_shared/catalog.ts';
import type { GarmentAttributes } from '../../supabase/functions/_shared/extraction.ts';
import { isIsoDate, isRecord } from '../../supabase/functions/_shared/guards.ts';
import { garmentAttributesFrom, savedAttributesFrom, type SavedAttributes } from '../../supabase/functions/_shared/savedAttributes.ts';
import type { GarmentCategory } from '../closet/catalog';
import { Constants, type Database } from '../lib/database.types';
import { isTripResponse, type TripResponse } from '../trips/tripResponse';
import { FORMAT_VERSION, garmentPhotoEntry, type PhotoKind, wearPhotoEntry, wishlistPhotoEntry } from './archiveManifest';

type GarmentStatus = Database['public']['Enums']['garment_status'];
type Verdict = Database['public']['Enums']['buy_verdict'];

export type ImportPhoto = { full: boolean; thumb: boolean };

export type ImportGarment = {
  id: string;
  /** The id it had where it was imported from, if it was: a round trip matches the original row. */
  sourceId: string | null;
  attributes: GarmentAttributes & { category: GarmentCategory | null };
  status: GarmentStatus;
  sold: boolean;
  suggest: boolean;
  reviewedAt: string | null;
  createdAt: string;
  price: number | null;
  currency: string | null;
  brand: string | null;
  size: string | null;
  notes: string | null;
  photo: ImportPhoto;
};

export type ImportOutfit = {
  id: string;
  sourceId: string | null;
  savedAt: string | null;
  createdAt: string;
  score: number | null;
  name: string | null;
  occasion: Occasion | null;
  garmentIds: string[];
};

export type ImportWear = {
  id: string;
  outfitId: string;
  wornOn: string;
  occasion: Occasion | null;
  score: number | null;
  createdAt: string;
  photo: ImportPhoto;
};

export type ImportPlanned = { id: string; plannedOn: string; garmentIds: string[]; occasion: Occasion | null };

export type ImportTrip = { id: string; city: string; startOn: string; endOn: string; occasion: Occasion | null; result: TripResponse };

export type ImportWishlistItem = {
  id: string;
  attributes: SavedAttributes;
  price: number | null;
  currency: string | null;
  brand: string | null;
  note: string | null;
  verdict: Verdict;
  duplicateIds: string[];
  newOutfits: number;
  photo: ImportPhoto;
};

export type ImportPlan = {
  exportedAt: string;
  garments: ImportGarment[];
  outfits: ImportOutfit[];
  wears: ImportWear[];
  plans: ImportPlanned[];
  trips: ImportTrip[];
  wishlist: ImportWishlistItem[];
  /** Each dismissed combination's garment ids. */
  dismissed: string[][];
  /** Rows dropped because they broke a rule. */
  invalid: number;
};

export type PreviewCounts = Record<'garments' | 'outfits' | 'wears' | 'plans' | 'trips' | 'wishlist' | 'photos', number>;

export type ManifestError = 'notExport' | 'newerVersion';

// The columns' CHECKs (docs/database.md), so the database never refuses a whole batch over one row.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// A timestamptz as Postgres prints it: a date and time, then a zone (fractions in between are left to Date.parse).
const TIMESTAMP_START = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d/;
const TIMESTAMP_ZONE = /(?:Z|[+-]\d\d:\d\d|[+-]\d\d)$/;
const CURRENCY = /^[A-Z]{3}$/;
const MAX_PRICE = 99_999_999.99;
const DAY_MS = 24 * 60 * 60 * 1000;

const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const isTimestamp = (value: unknown): value is string =>
  typeof value === 'string' && TIMESTAMP_START.test(value) && TIMESTAMP_ZONE.test(value) && Number.isFinite(Date.parse(value));
const isWhole = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const length = (text: string): number => Array.from(text).length;

/** Undefined when the value breaks the rule; null stays null. */
type Read<T> = T | undefined;

const nullable = <T>(value: unknown, read: (value: unknown) => Read<T>): Read<T | null> => (value === null ? null : read(value));
const text = (min: number, max: number) => (value: unknown): Read<string> => (typeof value === 'string' && length(value) >= min && length(value) <= max ? value : undefined);
const timestamp = (value: unknown): Read<string> => (isTimestamp(value) ? value : undefined);
// Absent from an export made before source ids existed.
const sourceIdOf = (value: unknown): Read<string | null> => (value === undefined ? null : nullable(value, (id) => (isUuid(id) ? id : undefined)));
const occasion = (value: unknown): Read<Occasion> => OCCASIONS.find((candidate) => candidate === value);
const score = (value: unknown): Read<number> => (isWhole(value, 0, 100) ? value : undefined);

/** Distinct uuids, between `min` and `max` of them. */
function uuids(value: unknown, min: number, max: number): Read<string[]> {
  if (!Array.isArray(value) || value.length < min || value.length > max || !value.every(isUuid)) return undefined;
  return new Set(value).size === value.length ? [...value] : undefined;
}

/** A price with its currency, or neither (`price_currency_check`). */
function priced(row: Record<string, unknown>): Read<{ price: number | null; currency: string | null }> {
  if (row.price === null && row.currency === null) return { price: null, currency: null };
  const { price, currency } = row;
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0 || price > MAX_PRICE) return undefined;
  return typeof currency === 'string' && CURRENCY.test(currency) ? { price, currency } : undefined;
}

type Photos = ReadonlyMap<string, Partial<Record<PhotoKind, unknown>>>;

/** Each photo pair by its row id; a later duplicate is ignored, like a duplicate row. */
function photosBy(value: unknown, idKey: 'garmentId' | 'wearId' | 'itemId'): Photos {
  const photos = new Map<string, Partial<Record<PhotoKind, unknown>>>();
  if (!Array.isArray(value)) return photos;
  for (const photo of value) {
    if (!isRecord(photo)) continue;
    const rowId = idKey === 'garmentId' ? photo.garmentId : idKey === 'wearId' ? photo.wearId : photo.itemId;
    if (isUuid(rowId) && !photos.has(rowId)) photos.set(rowId, { full: photo.full, thumb: photo.thumb });
  }
  return photos;
}

/** A photo counts only under its own canonical name, and only when the archive holds that entry. */
function photoOf(photos: Photos, rowId: string, entryOf: (rowId: string, kind: PhotoKind) => string, entries: ReadonlySet<string>): ImportPhoto {
  const pair = photos.get(rowId);
  const has = (kind: PhotoKind): boolean => {
    const entry = entryOf(rowId, kind);
    return (kind === 'full' ? pair?.full : pair?.thumb) === entry && entries.has(entry);
  };
  return { full: has('full'), thumb: has('thumb') };
}

const STATUSES: readonly GarmentStatus[] = Constants.public.Enums.garment_status;
const VERDICTS: readonly Verdict[] = Constants.public.Enums.buy_verdict;

function garmentOf(row: Record<string, unknown>, photos: Photos, entries: ReadonlySet<string>): ImportGarment | undefined {
  const attributes = garmentAttributesFrom(row);
  const status = STATUSES.find((candidate) => candidate === row.status);
  const money = priced(row);
  const reviewedAt = nullable(row.reviewed_at, timestamp);
  const brand = nullable(row.brand, text(1, 60));
  const size = nullable(row.size, text(1, 20));
  const notes = nullable(row.notes, text(1, 500));
  const sourceId = sourceIdOf(row.source_id);
  if (sourceId === undefined) return undefined;
  if (!isUuid(row.id) || attributes === null || status === undefined || money === undefined || !isTimestamp(row.created_at)) return undefined;
  if (typeof row.sold !== 'boolean' || (row.sold && status !== 'donated') || typeof row.suggest !== 'boolean') return undefined;
  if (reviewedAt === undefined || brand === undefined || size === undefined || notes === undefined) return undefined;
  const photo = photoOf(photos, row.id, garmentPhotoEntry, entries);
  return { id: row.id, sourceId, attributes, status, sold: row.sold, suggest: row.suggest, reviewedAt, createdAt: row.created_at, ...money, brand, size, notes, photo };
}

function outfitOf(row: Record<string, unknown>): ImportOutfit | undefined {
  const savedAt = nullable(row.saved_at, timestamp);
  const outfitScore = nullable(row.score, score);
  // `outfits_name_check`: 1–40 characters with no padding.
  const name = nullable(row.name, (value) => (typeof value === 'string' && value.trim() === value ? text(1, 40)(value) : undefined));
  const outfitOccasion = nullable(row.occasion, occasion);
  const items = Array.isArray(row.items) ? row.items.map((item: unknown) => (isRecord(item) ? item.garment_id : undefined)) : undefined;
  // An outfit keeps an item per garment still in the closet, so an old one may be down to one.
  const garmentIds = uuids(items, 1, MAX_OUTFIT_PIECES);
  const sourceId = sourceIdOf(row.source_id);
  if (!isUuid(row.id) || !isTimestamp(row.created_at) || savedAt === undefined || outfitScore === undefined || sourceId === undefined) return undefined;
  if (name === undefined || outfitOccasion === undefined || garmentIds === undefined) return undefined;
  return { id: row.id, sourceId, savedAt, createdAt: row.created_at, score: outfitScore, name, occasion: outfitOccasion, garmentIds };
}

function wearOf(row: Record<string, unknown>, photos: Photos, entries: ReadonlySet<string>): ImportWear | undefined {
  const wearOccasion = nullable(row.occasion, occasion);
  const wearScore = nullable(row.score, score);
  if (!isUuid(row.id) || !isUuid(row.outfit_id) || !isIsoDate(row.worn_on) || !isTimestamp(row.created_at)) return undefined;
  if (wearOccasion === undefined || wearScore === undefined) return undefined;
  // `wears_worn_on_not_future`: at most a day after the UTC date it was logged on.
  const loggedOn = Date.parse(`${new Date(Date.parse(row.created_at)).toISOString().slice(0, 10)}T00:00:00Z`);
  if (Date.parse(`${row.worn_on}T00:00:00Z`) > loggedOn + DAY_MS) return undefined;
  const photo = photoOf(photos, row.id, wearPhotoEntry, entries);
  return { id: row.id, outfitId: row.outfit_id, wornOn: row.worn_on, occasion: wearOccasion, score: wearScore, createdAt: row.created_at, photo };
}

function planOf(row: Record<string, unknown>): ImportPlanned | undefined {
  const planOccasion = nullable(row.occasion, occasion);
  const garmentIds = uuids(row.garment_ids, MIN_OUTFIT_PIECES, MAX_OUTFIT_PIECES);
  if (!isUuid(row.id) || !isIsoDate(row.planned_on) || garmentIds === undefined || planOccasion === undefined) return undefined;
  return { id: row.id, plannedOn: row.planned_on, garmentIds, occasion: planOccasion };
}

function tripOf(row: Record<string, unknown>): ImportTrip | undefined {
  const tripOccasion = nullable(row.occasion, occasion);
  if (!isUuid(row.id) || typeof row.city !== 'string' || length(row.city.trim()) < 1 || length(row.city.trim()) > 100) return undefined;
  if (!isIsoDate(row.start_on) || !isIsoDate(row.end_on) || tripOccasion === undefined || !isTripResponse(row.result)) return undefined;
  const days = (Date.parse(row.end_on) - Date.parse(row.start_on)) / DAY_MS;
  if (days < 0 || days > 9) return undefined;
  return { id: row.id, city: row.city, startOn: row.start_on, endOn: row.end_on, occasion: tripOccasion, result: row.result };
}

function wishlistItemOf(row: Record<string, unknown>, photos: Photos, entries: ReadonlySet<string>): ImportWishlistItem | undefined {
  const attributes = savedAttributesFrom(row);
  const money = priced(row);
  const brand = nullable(row.brand, text(1, 60));
  const note = nullable(row.note, text(1, 200));
  const verdict = VERDICTS.find((candidate) => candidate === row.verdict);
  const duplicateIds = uuids(row.duplicate_ids, 0, 3);
  if (!isUuid(row.id) || attributes === null || money === undefined || brand === undefined || note === undefined) return undefined;
  if (verdict === undefined || duplicateIds === undefined || !isWhole(row.new_outfits, 0, Number.MAX_SAFE_INTEGER)) return undefined;
  const photo = photoOf(photos, row.id, wishlistPhotoEntry, entries);
  return { id: row.id, attributes, ...money, brand, note, verdict, duplicateIds, newOutfits: row.new_outfits, photo };
}

/** `outfit_key`: 2–6 lowercase uuids, comma-separated. */
function dismissedOf(row: Record<string, unknown>): string[] | undefined {
  return typeof row.outfit_key === 'string' ? uuids(row.outfit_key.split(','), MIN_OUTFIT_PIECES, MAX_OUTFIT_PIECES) : undefined;
}

/** Reads each row of a section; a row that isn't an object, breaks a rule or repeats an id is counted. */
function rows<T>(section: unknown[], read: (row: Record<string, unknown>) => T | undefined, idOf: (row: T) => string, counter: { invalid: number }): T[] {
  const kept = new Map<string, T>();
  for (const row of section) {
    const value = isRecord(row) ? read(row) : undefined;
    if (value === undefined || kept.has(idOf(value))) {
      counter.invalid += 1;
    } else {
      kept.set(idOf(value), value);
    }
  }
  return [...kept.values()];
}

const SECTIONS = ['garments', 'outfits', 'wears', 'dismissedOutfits', 'plannedOutfits', 'savedTrips', 'wishlistItems', 'photos', 'wearPhotos', 'wishlistPhotos'] as const;

/** The import's view of a version 2 manifest; `entries` are the names the archive holds. */
export function parseManifest(value: unknown, entries: ReadonlySet<string>): { ok: true; plan: ImportPlan } | { ok: false; error: ManifestError } {
  if (!isRecord(value)) return { ok: false, error: 'notExport' };
  if (typeof value.formatVersion === 'number' && value.formatVersion > FORMAT_VERSION) return { ok: false, error: 'newerVersion' };
  if (value.formatVersion !== FORMAT_VERSION || typeof value.exportedAt !== 'string') return { ok: false, error: 'notExport' };
  const fields = new Map(Object.entries(value));
  const sections = new Map<(typeof SECTIONS)[number], unknown[]>();
  for (const name of SECTIONS) {
    const section = fields.get(name);
    if (!Array.isArray(section)) return { ok: false, error: 'notExport' };
    sections.set(name, section);
  }
  const section = (name: (typeof SECTIONS)[number]): unknown[] => sections.get(name) ?? [];
  const counter = { invalid: 0 };
  const garmentPhotos = photosBy(section('photos'), 'garmentId');
  const wearPhotos = photosBy(section('wearPhotos'), 'wearId');
  const wishlistPhotos = photosBy(section('wishlistPhotos'), 'itemId');

  const garments = rows(section('garments'), (row) => garmentOf(row, garmentPhotos, entries), (row) => row.id, counter);
  const outfits = rows(section('outfits'), outfitOf, (row) => row.id, counter);
  const outfitIds = new Set(outfits.map((outfit) => outfit.id));
  const wears = rows(
    section('wears'),
    (row) => {
      const wear = wearOf(row, wearPhotos, entries);
      return wear !== undefined && outfitIds.has(wear.outfitId) ? wear : undefined;
    },
    (row) => row.id,
    counter,
  );
  const worn = new Set(wears.map((wear) => wear.outfitId));
  const dismissed = rows(section('dismissedOutfits'), dismissedOf, (ids) => ids.join(','), counter);
  return {
    ok: true,
    plan: {
      exportedAt: value.exportedAt,
      garments,
      // An unsaved outfit no wear names is a leftover of a deleted diary entry: nothing to rebuild.
      outfits: outfits.filter((outfit) => outfit.savedAt !== null || worn.has(outfit.id)),
      wears,
      plans: rows(section('plannedOutfits'), planOf, (row) => row.id, counter),
      trips: rows(section('savedTrips'), tripOf, (row) => row.id, counter),
      wishlist: rows(section('wishlistItems'), (row) => wishlistItemOf(row, wishlistPhotos, entries), (row) => row.id, counter),
      dismissed,
      invalid: counter.invalid,
    },
  };
}

const hasPhoto = ({ photo }: { photo: ImportPhoto }): boolean => photo.full || photo.thumb;

/** What the import screen lists before anything is written: saved outfits only (worn ones come with the diary). */
export function previewCounts(plan: ImportPlan): PreviewCounts {
  return {
    garments: plan.garments.length,
    outfits: plan.outfits.filter((outfit) => outfit.savedAt !== null).length,
    wears: plan.wears.length,
    plans: plan.plans.length,
    trips: plan.trips.length,
    wishlist: plan.wishlist.length,
    photos: [...plan.garments, ...plan.wears, ...plan.wishlist].filter(hasPhoto).length,
  };
}
