// "Import a closet": an export's rows under new ids in the signed-in account, step by step, with the id
// map kept between runs so an interrupted import resumes (docs/architecture.md#exporting-and-importing-a-closet).

import type { TripResponse } from '../trips/tripResponse';
import { garmentPhotoEntry, type PhotoKind, wearPhotoEntry, wishlistPhotoEntry } from './archiveManifest';
import type { ImportGarment, ImportPhoto, ImportPlan } from './importManifest';
import { ImportStoreError, type ImportStore, type PhotoFolder, type Rows } from './importStore';
import { ArchiveDamagedError } from './zipReader';

export type ImportTable = 'garments' | 'outfits' | 'wears' | 'plans' | 'trips' | 'wishlist';
type ImportStep = 'lookup' | 'garments' | 'garmentPhotos' | 'outfits' | 'items' | 'wears' | 'plans' | 'trips' | 'wishlist' | 'dismissed';
type Counts = { added: number; alreadyThere: number; skipped: number };

export type ImportReport = { added: Record<ImportTable, number>; alreadyThere: number; skipped: number };

/** What a run leaves for the next one, as JSON: kv `closetImport.<userId>` (`importState.ts`). */
export type ImportState = {
  version: 1;
  /** The file it belongs to: the manifest's CRC and size. */
  file: string;
  /** Old id → new id, per table. */
  ids: Record<ImportTable, [string, string][]>;
  /** Garments and outfits the account already had (by old id): nothing of theirs is written again. */
  existing: { garments: string[]; outfits: string[] };
  /** Garments and outfits that didn't make it (by old id): a row naming one drops it. */
  dropped: { garments: string[]; outfits: string[] };
  /** Garments (by old id) whose photos are in the upload queue, or need none. */
  queued: string[];
  /** Each finished step with what it counted. */
  done: [ImportStep, Counts][];
};

export type ImportDeps = {
  store: ImportStore;
  userId: string;
  /** An archive entry's bytes; null when the archive doesn't hold it. May throw on a damaged entry. */
  readPhoto(entry: string): Promise<Uint8Array<ArrayBuffer> | null>;
  /** Hands a garment's photos to the upload queue; rejects when they can't be stored on the device. */
  queueGarmentPhoto(garmentId: string, photos: { full: Uint8Array<ArrayBuffer>; thumb: Uint8Array<ArrayBuffer> }): Promise<void>;
  loadState(): ImportState | null;
  saveState(state: ImportState): void;
  /** After a finished run: the same file imported again starts over and finds its rows already here. */
  clearState(): void;
  newId(): string;
  /** The UTC day, for the planner's window. */
  today: string;
  onProgress?(done: number, total: number): void;
};

export type ImportResult = { ok: true; report: ImportReport } | { ok: false; error: 'network' | 'unknown' };

const TABLES: readonly ImportTable[] = ['garments', 'outfits', 'wears', 'plans', 'trips', 'wishlist'];
const BATCH = 100;
const ITEM_BATCH = 500;
const WEAR_BATCH = 50;
const SAVE_EVERY = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const chunks = <T>(rows: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, n) => rows.slice(n * size, (n + 1) * size));

const isKind = (error: unknown, kind: ImportStoreError['kind']): boolean => error instanceof ImportStoreError && error.kind === kind;

const shiftDay = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The run's memory: maps and sets, read from and written back to `ImportState`. */
class Ledger {
  readonly ids: Map<ImportTable, Map<string, string>>;
  readonly existing: { garments: Set<string>; outfits: Set<string> };
  readonly dropped: { garments: Set<string>; outfits: Set<string> };
  readonly queued: Set<string>;
  readonly done: Map<ImportStep, Counts>;
  readonly file: string;

  constructor(file: string, state: ImportState | null) {
    this.file = file;
    const stored = new Map(Object.entries(state?.ids ?? {}));
    this.ids = new Map(TABLES.map((table) => [table, new Map(stored.get(table))]));
    this.existing = { garments: new Set(state?.existing.garments), outfits: new Set(state?.existing.outfits) };
    this.dropped = { garments: new Set(state?.dropped.garments), outfits: new Set(state?.dropped.outfits) };
    this.queued = new Set(state?.queued);
    this.done = new Map(state?.done);
  }

  map(table: ImportTable): Map<string, string> {
    const map = this.ids.get(table);
    if (map === undefined) throw new Error(`import: no map for ${table}`);
    return map;
  }

  newId(table: ImportTable, oldId: string): string {
    const newId = this.map(table).get(oldId);
    if (newId === undefined) throw new Error('import: unassigned id');
    return newId;
  }

  /** The new id a reference to this garment carries, or undefined when the garment didn't make it. */
  garment(oldId: string): string | undefined {
    return this.dropped.garments.has(oldId) ? undefined : this.map('garments').get(oldId);
  }

  toState(): ImportState {
    const ids = Object.fromEntries(TABLES.map((table) => [table, [...this.map(table)]])) as Record<ImportTable, [string, string][]>;
    return {
      version: 1,
      file: this.file,
      ids,
      existing: { garments: [...this.existing.garments], outfits: [...this.existing.outfits] },
      dropped: { garments: [...this.dropped.garments], outfits: [...this.dropped.outfits] },
      queued: [...this.queued],
      done: [...this.done],
    };
  }
}

/** Inserts in batches; a batch the database refuses goes again row by row, and each refused row is passed on. */
async function insertEach<T>(rows: readonly T[], size: number, insert: (batch: T[]) => Promise<void>, refused: (row: T) => void): Promise<void> {
  for (const batch of chunks(rows, size)) {
    try {
      await insert(batch);
    } catch (error) {
      if (!isKind(error, 'refused')) throw error;
      for (const row of batch) {
        try {
          await insert([row]);
        } catch (single) {
          if (!isKind(single, 'refused')) throw single;
          refused(row);
        }
      }
    }
  }
}

/** Only known fields, with each garment id remapped and an unmapped one dropped. */
function remapTrip(result: TripResponse, garment: (oldId: string) => string | undefined): TripResponse {
  if (result.kind === 'too_small') return { kind: 'too_small', missing: [...result.missing] };
  return {
    kind: 'ok',
    city: result.city,
    days: result.days.map(({ date, weather, garmentIds }) => ({
      date,
      weather: weather === null ? null : { tempC: weather.tempC, condition: weather.condition, band: weather.band, rain: weather.rain },
      garmentIds: garmentIds === null ? null : garmentIds.flatMap((id) => garment(id) ?? []),
    })),
    packing: result.packing.map(({ slot, items }) => ({
      slot,
      items: items.flatMap(({ garmentId, days }) => {
        const mapped = garment(garmentId);
        return mapped === undefined ? [] : [{ garmentId: mapped, days }];
      }),
    })),
  };
}

const wishlistKey = (row: { category: string; colors?: string[]; pattern?: string | null; material?: string | null; brand?: string | null; note?: string | null; price?: number | null; currency?: string | null }): string =>
  JSON.stringify([row.category, [...(row.colors ?? [])].sort(), row.pattern ?? null, row.material ?? null, row.brand ?? null, row.note ?? null, row.price ?? null, row.currency ?? null]);

function garmentRow(garment: ImportGarment, newId: string, userId: string): Rows['garment'] {
  const { attributes } = garment;
  return {
    id: newId,
    user_id: userId,
    source_id: garment.id,
    category: attributes.category,
    colors: attributes.colors,
    pattern: attributes.pattern,
    material: attributes.material,
    formality: attributes.formality,
    seasons: attributes.seasons,
    warmth: attributes.warmth,
    fit: attributes.fit,
    occasions: attributes.occasions,
    status: garment.status,
    sold: garment.sold,
    suggest: garment.suggest,
    reviewed_at: garment.reviewedAt,
    created_at: garment.createdAt,
    price: garment.price,
    currency: garment.currency,
    brand: garment.brand,
    size: garment.size,
    notes: garment.notes,
  };
}

/** Runs the steps not yet done for this file, saving the state after each, and reports what the finished import did. */
export async function runImport(plan: ImportPlan, file: string, deps: ImportDeps): Promise<ImportResult> {
  const { store, userId } = deps;
  const stored = deps.loadState();
  const ledger = new Ledger(file, stored !== null && stored.file === file ? stored : null);
  const save = (): void => {
    deps.saveState(ledger.toState());
  };
  const total = plan.garments.length + plan.outfits.length + plan.wears.length + plan.plans.length + plan.trips.length + plan.wishlist.length + plan.dismissed.length;
  let progress = 0;
  const advance = (rows: number): void => {
    progress += rows;
    deps.onProgress?.(progress, total);
  };

  /** Runs one step unless done, counts it, records it done and saves. */
  const step = async (name: ImportStep, rows: number, body: (counts: Counts) => Promise<void>): Promise<void> => {
    if (!ledger.done.has(name)) {
      const counts: Counts = { added: 0, alreadyThere: 0, skipped: 0 };
      await body(counts);
      ledger.done.set(name, counts);
      save();
    }
    advance(rows);
  };

  /**
   * Both kinds of a photo, one standing in for a missing other; null without either, or for a damaged
   * entry (retrying can't mend it). Any other read failure (the file closed under the run) throws, so
   * the run stops unrecorded and the next one reads it again.
   */
  const photoPair = async (
    photo: ImportPhoto,
    entryOf: (kind: PhotoKind) => string,
  ): Promise<{ full: Uint8Array<ArrayBuffer>; thumb: Uint8Array<ArrayBuffer> } | null> => {
    if (!photo.full && !photo.thumb) return null;
    const read = async (kind: PhotoKind, present: boolean): Promise<Uint8Array<ArrayBuffer> | null> => (present ? deps.readPhoto(entryOf(kind)) : null);
    try {
      const full = await read('full', photo.full);
      const thumb = await read('thumb', photo.thumb);
      const either = full ?? thumb;
      return either === null ? null : { full: full ?? either, thumb: thumb ?? either };
    } catch (error) {
      if (error instanceof ArchiveDamagedError) return null;
      throw error;
    }
  };

  // Counts follow the preview: a worn outfit comes with its diary entry, so only saved ones count.
  const savedOutfits = new Set(plan.outfits.flatMap((outfit) => (outfit.savedAt === null ? [] : [outfit.id])));
  const counted = (table: 'garments' | 'outfits', oldId: string): boolean => table === 'garments' || savedOutfits.has(oldId);

  /** Uploads a row's photos; false when there are none, or the upload was refused (the row goes in without them). */
  const uploadPair = async (folder: PhotoFolder, rowId: string, photos: { full: Uint8Array<ArrayBuffer>; thumb: Uint8Array<ArrayBuffer> } | null): Promise<boolean> => {
    if (photos === null) return false;
    try {
      await store.uploadPhoto(folder, rowId, 'full', photos.full);
      await store.uploadPhoto(folder, rowId, 'thumb', photos.thumb);
      return true;
    } catch (error) {
      if (!isKind(error, 'refused')) throw error;
      return false;
    }
  };

  try {
    for (const [table, oldIds] of [
      ['garments', plan.garments.map((row) => row.id)],
      ['outfits', plan.outfits.map((row) => row.id)],
      ['wears', plan.wears.map((row) => row.id)],
      ['plans', plan.plans.map((row) => row.id)],
      ['trips', plan.trips.map((row) => row.id)],
      ['wishlist', plan.wishlist.map((row) => row.id)],
    ] as const) {
      const map = ledger.map(table);
      for (const oldId of oldIds) if (!map.has(oldId)) map.set(oldId, deps.newId());
    }
    save();

    /**
     * Rows this account already holds: a re-import (their source id is the file's id), the account the
     * file came from (their own id is), or a round trip (their own id is the file row's source id).
     */
    const matchExisting = (table: 'garments' | 'outfits', fileRows: readonly { id: string; sourceId: string | null }[], found: readonly { id: string; source_id: string | null }[], counts: Counts): void => {
      const map = ledger.map(table);
      const existing = table === 'garments' ? ledger.existing.garments : ledger.existing.outfits;
      const bySource = new Map(fileRows.flatMap((row) => (row.sourceId === null ? [] : [[row.sourceId, row.id] as const])));
      for (const row of found) {
        const oldId = row.source_id !== null && map.has(row.source_id) ? row.source_id : map.has(row.id) ? row.id : (bySource.get(row.id) ?? null);
        if (oldId === null || existing.has(oldId) || map.get(oldId) === row.id) continue;
        map.set(oldId, row.id);
        existing.add(oldId);
        if (table === 'garments') ledger.queued.add(oldId);
        if (counted(table, oldId)) counts.alreadyThere += 1;
      }
    };
    const idsToFind = (rows: readonly { id: string; sourceId: string | null }[]): string[] => [...new Set(rows.flatMap((row) => (row.sourceId === null ? [row.id] : [row.id, row.sourceId])))];

    await step('lookup', 0, async (counts) => {
      matchExisting('garments', plan.garments, await store.findGarments(idsToFind(plan.garments)), counts);
      matchExisting('outfits', plan.outfits, await store.findOutfits(idsToFind(plan.outfits)), counts);
    });

    /**
     * Inserts a batch of garments or outfits; on a source id another run (another phone) imported since
     * the lookup, maps those rows to the ones already there and sends the rest once more.
     */
    const insertMapping = async <T extends { id: string; source_id: string | null }>(
      table: 'garments' | 'outfits',
      batch: T[],
      insert: (rows: T[]) => Promise<void>,
      counts: Counts,
    ): Promise<void> => {
      try {
        await insert(batch);
        return;
      } catch (error) {
        if (!isKind(error, 'conflict')) throw error;
      }
      const sources = new Set(batch.flatMap((row) => row.source_id ?? []));
      const found = await (table === 'garments' ? store.findGarments([...sources]) : store.findOutfits([...sources]));
      const existing = table === 'garments' ? ledger.existing.garments : ledger.existing.outfits;
      for (const row of found) {
        if (row.source_id === null || !sources.has(row.source_id) || existing.has(row.source_id)) continue;
        ledger.map(table).set(row.source_id, row.id);
        existing.add(row.source_id);
        if (table === 'garments') ledger.queued.add(row.source_id);
        if (counted(table, row.source_id)) counts.alreadyThere += 1;
      }
      const rest = batch.filter((row) => !existing.has(row.source_id ?? ''));
      if (rest.length > 0) await insert(rest);
    };

    await step('garments', plan.garments.length, async (counts) => {
      const rows = plan.garments.filter((garment) => !ledger.existing.garments.has(garment.id)).map((garment) => garmentRow(garment, ledger.newId('garments', garment.id), userId));
      await insertEach(
        rows,
        BATCH,
        (batch) => insertMapping('garments', batch, (part) => store.insertGarments(part), counts),
        (row) => {
          ledger.dropped.garments.add(row.source_id ?? '');
          counts.skipped += 1;
        },
      );
      counts.added = rows.length - counts.skipped - counts.alreadyThere;
    });

    await step('garmentPhotos', 0, async (counts) => {
      let sinceSave = 0;
      for (const garment of plan.garments) {
        if (ledger.queued.has(garment.id) || ledger.dropped.garments.has(garment.id)) continue;
        const photos = await photoPair(garment.photo, (kind) => garmentPhotoEntry(garment.id, kind));
        if (photos !== null) await deps.queueGarmentPhoto(ledger.newId('garments', garment.id), photos);
        else if (garment.photo.full || garment.photo.thumb) counts.skipped += 1;
        ledger.queued.add(garment.id);
        sinceSave += 1;
        if (sinceSave % SAVE_EVERY === 0) save();
      }
    });

    await step('outfits', plan.outfits.length, async (counts) => {
      const rows: Rows['outfit'][] = [];
      for (const outfit of plan.outfits) {
        if (ledger.existing.outfits.has(outfit.id)) continue;
        if (!outfit.garmentIds.some((garmentId) => ledger.garment(garmentId) !== undefined)) {
          ledger.dropped.outfits.add(outfit.id);
          if (counted('outfits', outfit.id)) counts.skipped += 1;
          continue;
        }
        const { savedAt, createdAt, score, name, occasion } = outfit;
        rows.push({ id: ledger.newId('outfits', outfit.id), user_id: userId, source_id: outfit.id, saved_at: savedAt, created_at: createdAt, score, name, occasion });
      }
      await insertEach(
        rows,
        BATCH,
        (batch) => insertMapping('outfits', batch, (part) => store.insertOutfits(part), counts),
        (row) => {
          ledger.dropped.outfits.add(row.source_id ?? '');
          if (counted('outfits', row.source_id ?? '')) counts.skipped += 1;
        },
      );
      const inserted = (row: Rows['outfit']): boolean => !ledger.dropped.outfits.has(row.source_id ?? '') && !ledger.existing.outfits.has(row.source_id ?? '');
      counts.added = rows.filter((row) => row.saved_at !== null && inserted(row)).length;
    });

    await step('items', 0, async () => {
      const items = plan.outfits
        .filter((outfit) => !ledger.existing.outfits.has(outfit.id) && !ledger.dropped.outfits.has(outfit.id))
        .flatMap((outfit) =>
          outfit.garmentIds.flatMap((garmentId) => {
            const mapped = ledger.garment(garmentId);
            return mapped === undefined ? [] : [{ outfit_id: ledger.newId('outfits', outfit.id), garment_id: mapped }];
          }),
        );
      for (const batch of chunks(items, ITEM_BATCH)) await store.insertOutfitItems(batch);
    });

    await step('wears', plan.wears.length, async (counts) => {
      // An outfit already here (a newer export, a re-import) keeps the wears it has, matched by day; the rest go in.
      const dayKey = (outfitId: string, day: string): string => JSON.stringify([outfitId, day]);
      const kept = [...new Set(plan.wears.filter((wear) => ledger.existing.outfits.has(wear.outfitId)).map((wear) => ledger.newId('outfits', wear.outfitId)))];
      const there = new Map<string, number>();
      for (const row of kept.length === 0 ? [] : await store.findWears(kept)) {
        const key = dayKey(row.outfit_id, row.worn_on);
        there.set(key, (there.get(key) ?? 0) + 1);
      }
      const wears = plan.wears.filter((wear) => {
        if (ledger.dropped.outfits.has(wear.outfitId)) {
          counts.skipped += 1;
          return false;
        }
        const key = dayKey(ledger.newId('outfits', wear.outfitId), wear.wornOn);
        const left = there.get(key) ?? 0;
        if (left === 0) return true;
        there.set(key, left - 1);
        counts.alreadyThere += 1;
        return false;
      });
      let refused = 0;
      for (const batch of chunks(wears, WEAR_BATCH)) {
        const rows: Rows['wear'][] = [];
        for (const wear of batch) {
          const wearId = ledger.newId('wears', wear.id);
          const photos = await photoPair(wear.photo, (kind) => wearPhotoEntry(wear.id, kind));
          const attached = await uploadPair('wears', wearId, photos);
          const { wornOn, occasion, score, createdAt } = wear;
          // `'now'`: the server's clock stamps the photo, like the Diary's own attach.
          rows.push({ id: wearId, user_id: userId, outfit_id: ledger.newId('outfits', wear.outfitId), worn_on: wornOn, occasion, score, created_at: createdAt, photo_updated_at: attached ? 'now' : null });
        }
        await insertEach(rows, WEAR_BATCH, (part) => store.insertWears(part), () => {
          refused += 1;
        });
      }
      counts.skipped += refused;
      counts.added = wears.length - refused;
    });

    await step('plans', plan.plans.length, async (counts) => {
      // The planner's policy: from yesterday to 14 days ahead (UTC); an older plan has nothing left to do.
      const [from, to] = [shiftDay(deps.today, -1), shiftDay(deps.today, 14)];
      for (const planned of plan.plans) {
        const garmentIds = planned.garmentIds.flatMap((garmentId) => ledger.garment(garmentId) ?? []);
        if (planned.plannedOn < from || planned.plannedOn > to || garmentIds.length < 2) {
          counts.skipped += 1;
          continue;
        }
        try {
          await store.insertPlan({ id: ledger.newId('plans', planned.id), user_id: userId, planned_on: planned.plannedOn, garment_ids: garmentIds, occasion: planned.occasion });
          counts.added += 1;
        } catch (error) {
          if (isKind(error, 'conflict')) counts.alreadyThere += 1;
          else if (isKind(error, 'refused')) counts.skipped += 1;
          else throw error;
        }
      }
    });

    await step('trips', plan.trips.length, async (counts) => {
      const keyOf = (city: string, start: string, end: string): string => JSON.stringify([city, start, end]);
      const there = new Set((await store.tripKeys()).map((trip) => keyOf(trip.city, trip.start_on, trip.end_on)));
      for (const trip of plan.trips) {
        if (there.has(keyOf(trip.city, trip.startOn, trip.endOn))) {
          counts.alreadyThere += 1;
          continue;
        }
        const result = remapTrip(trip.result, (garmentId) => ledger.garment(garmentId));
        try {
          await store.insertTrip({
            id: ledger.newId('trips', trip.id),
            user_id: userId,
            city: trip.city,
            start_on: trip.startOn,
            end_on: trip.endOn,
            occasion: trip.occasion,
            result,
          });
          counts.added += 1;
        } catch (error) {
          if (!isKind(error, 'refused')) throw error;
          counts.skipped += 1;
        }
      }
    });

    await step('wishlist', plan.wishlist.length, async (counts) => {
      const there = new Set((await store.wishlistItems()).map(wishlistKey));
      for (const item of plan.wishlist) {
        const row: Rows['wishlistItem'] = {
          id: ledger.newId('wishlist', item.id),
          user_id: userId,
          ...item.attributes,
          price: item.price,
          currency: item.currency,
          brand: item.brand,
          note: item.note,
          verdict: item.verdict,
          duplicate_ids: item.duplicateIds.flatMap((garmentId) => ledger.garment(garmentId) ?? []),
          new_outfits: item.newOutfits,
        };
        if (there.has(wishlistKey(row))) {
          counts.alreadyThere += 1;
          continue;
        }
        const attached = await uploadPair('wishlist', row.id, await photoPair(item.photo, (kind) => wishlistPhotoEntry(item.id, kind)));
        try {
          await store.insertWishlistItem(row);
          counts.added += 1;
        } catch (error) {
          if (!isKind(error, 'refused')) throw error;
          // The list is full (or the row refused): its photos would belong to nothing.
          if (attached) await store.removePhotos('wishlist', row.id);
          counts.skipped += 1;
        }
      }
    });

    await step('dismissed', plan.dismissed.length, async (counts) => {
      const rows: Rows['dismissed'][] = [];
      for (const garmentIds of plan.dismissed) {
        const mapped = garmentIds.flatMap((garmentId) => ledger.garment(garmentId) ?? []);
        if (mapped.length === garmentIds.length) rows.push({ user_id: userId, outfit_key: [...mapped].sort().join(',') });
        else counts.skipped += 1;
      }
      await insertEach(rows, BATCH, (batch) => store.insertDismissed(batch), () => {
        counts.skipped += 1;
      });
    });
  } catch (error) {
    save();
    return { ok: false, error: isKind(error, 'network') ? 'network' : 'unknown' };
  }
  deps.clearState();

  const added = new Map<ImportTable, number>(TABLES.map((table) => [table, 0]));
  const stepTable = new Map<ImportStep, ImportTable>([
    ['garments', 'garments'],
    ['outfits', 'outfits'],
    ['wears', 'wears'],
    ['plans', 'plans'],
    ['trips', 'trips'],
    ['wishlist', 'wishlist'],
  ]);
  let alreadyThere = 0;
  // The rows the file held but couldn't be used: the preview listed them as skipped.
  let skipped = plan.invalid;
  for (const [name, counts] of ledger.done) {
    const table = stepTable.get(name);
    if (table !== undefined) added.set(table, (added.get(table) ?? 0) + counts.added);
    alreadyThere += counts.alreadyThere;
    skipped += counts.skipped;
  }
  return { ok: true, report: { added: Object.fromEntries(added) as Record<ImportTable, number>, alreadyThere, skipped } };
}
