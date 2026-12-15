import { exportFixture, id } from '../../test/exportFixture';
import { buildManifest, MANIFEST_NAME } from '../archiveManifest';
import { runImport, type ImportDeps, type ImportState } from '../closetImport';
import { parseManifest, previewCounts, type ImportPlan } from '../importManifest';
import { ArchiveDamagedError } from '../zipReader';
import { ImportStoreError, type ImportStore, type Rows } from '../importStore';

const USER = '99999999-0000-4000-8000-000000000001';
const FILE = 'cbf43926-1234';
const TODAY = '2026-12-11';

type Garment = Rows['garment'];

/** The database as the import sees it through RLS: the constraints it relies on, and failures on demand. */
class FakeStore implements ImportStore {
  garments = new Map<string, Garment>();
  outfits = new Map<string, Rows['outfit']>();
  items = new Set<string>();
  wears = new Map<string, Rows['wear']>();
  plans = new Map<string, Rows['plan']>();
  trips = new Map<string, Rows['trip']>();
  wishlist = new Map<string, Rows['wishlistItem']>();
  dismissed = new Set<string>();
  photos = new Map<string, Uint8Array>();
  calls = 0;
  failAfter: number | null = null;
  refuse: (row: Record<string, unknown>) => boolean = () => false;
  tripLimit = 50;

  private tick(): void {
    this.calls += 1;
    if (this.failAfter !== null && this.calls > this.failAfter) throw new ImportStoreError('network');
  }

  private check(row: Record<string, unknown>): void {
    if (this.refuse(row)) throw new ImportStoreError('refused');
  }

  findGarments(ids: readonly string[]): Promise<{ id: string; source_id: string | null }[]> {
    this.tick();
    return Promise.resolve([...this.garments.values()].filter((row) => ids.includes(row.id) || (row.source_id !== null && ids.includes(row.source_id))));
  }

  findOutfits(ids: readonly string[]): Promise<{ id: string; source_id: string | null }[]> {
    this.tick();
    return Promise.resolve([...this.outfits.values()].filter((row) => ids.includes(row.id) || (row.source_id !== null && ids.includes(row.source_id))));
  }

  findWears(outfitIds: readonly string[]): Promise<{ outfit_id: string; worn_on: string }[]> {
    this.tick();
    return Promise.resolve([...this.wears.values()].filter((row) => outfitIds.includes(row.outfit_id)));
  }

  tripKeys(): Promise<{ city: string; start_on: string; end_on: string }[]> {
    this.tick();
    return Promise.resolve([...this.trips.values()]);
  }

  wishlistItems(): Promise<Rows['wishlistItem'][]> {
    this.tick();
    return Promise.resolve([...this.wishlist.values()]);
  }

  insertGarments(rows: readonly Garment[]): Promise<void> {
    this.tick();
    for (const row of rows) this.check(row);
    for (const row of rows) {
      if ([...this.garments.values()].some((other) => other.id !== row.id && other.source_id === row.source_id)) throw new ImportStoreError('conflict');
    }
    for (const row of rows) if (!this.garments.has(row.id)) this.garments.set(row.id, row);
    return Promise.resolve();
  }

  insertOutfits(rows: readonly Rows['outfit'][]): Promise<void> {
    this.tick();
    for (const row of rows) this.check(row);
    for (const row of rows) if (!this.outfits.has(row.id)) this.outfits.set(row.id, row);
    return Promise.resolve();
  }

  insertOutfitItems(rows: readonly Rows['outfitItem'][]): Promise<void> {
    this.tick();
    for (const row of rows) {
      if (!this.garments.has(row.garment_id) || !this.outfits.has(row.outfit_id)) throw new ImportStoreError('unknown');
      this.items.add(`${row.outfit_id}:${row.garment_id}`);
    }
    return Promise.resolve();
  }

  insertWears(rows: readonly Rows['wear'][]): Promise<void> {
    this.tick();
    for (const row of rows) this.check(row);
    for (const row of rows) if (!this.wears.has(row.id)) this.wears.set(row.id, row);
    return Promise.resolve();
  }

  insertPlan(row: Rows['plan']): Promise<void> {
    this.tick();
    this.check(row);
    if ([...this.plans.values()].some((other) => other.id !== row.id && other.planned_on === row.planned_on)) throw new ImportStoreError('conflict');
    if (!this.plans.has(row.id)) this.plans.set(row.id, row);
    return Promise.resolve();
  }

  insertTrip(row: Rows['trip']): Promise<void> {
    this.tick();
    this.check(row);
    if (!this.trips.has(row.id) && this.trips.size >= this.tripLimit) throw new ImportStoreError('refused');
    if (!this.trips.has(row.id)) this.trips.set(row.id, row);
    return Promise.resolve();
  }

  insertWishlistItem(row: Rows['wishlistItem']): Promise<void> {
    this.tick();
    this.check(row);
    if (!this.wishlist.has(row.id)) this.wishlist.set(row.id, row);
    return Promise.resolve();
  }

  insertDismissed(rows: readonly Rows['dismissed'][]): Promise<void> {
    this.tick();
    for (const row of rows) this.dismissed.add(row.outfit_key);
    return Promise.resolve();
  }

  uploadPhoto(folder: 'wears' | 'wishlist', rowId: string, kind: 'full' | 'thumb', bytes: Uint8Array): Promise<void> {
    this.tick();
    this.photos.set(`${folder}/${rowId}/${kind}`, bytes);
    return Promise.resolve();
  }

  removePhotos(folder: 'wears' | 'wishlist', rowId: string): Promise<void> {
    this.tick();
    this.photos.delete(`${folder}/${rowId}/full`);
    this.photos.delete(`${folder}/${rowId}/thumb`);
    return Promise.resolve();
  }
}

function plan(): ImportPlan {
  const { manifest, downloads } = buildManifest(exportFixture());
  const parsed = parseManifest(JSON.parse(JSON.stringify(manifest)), new Set([MANIFEST_NAME, ...downloads.map((download) => download.entry)]));
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.plan;
}

/** Each entry's bytes name it, so a test can tell which photo went where. */
const photoBytes = (entry: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(entry);

// Never reset: like random uuids, no two runs hand out the same id.
let next = 0;

function deps(store: FakeStore, saved: { state: ImportState | null } = { state: null }): ImportDeps & { queued: [string, string, string][] } {
  const queued: [string, string, string][] = [];
  return {
    store,
    userId: USER,
    today: TODAY,
    newId: () => {
      next += 1;
      return `aaaaaaaa-0000-4000-8000-${next.toString(16).padStart(12, '0')}`;
    },
    readPhoto: (entry) => Promise.resolve(photoBytes(entry)),
    queueGarmentPhoto: (garmentId, photos) => {
      queued.push([garmentId, new TextDecoder().decode(photos.full), new TextDecoder().decode(photos.thumb)]);
      return Promise.resolve();
    },
    loadState: () => saved.state,
    saveState: (state) => {
      saved.state = JSON.parse(JSON.stringify(state)) as ImportState;
    },
    clearState: () => {
      saved.state = null;
    },
    queued,
  };
}

const newIdOf = (store: FakeStore, sourceId: string): string => [...store.garments.values()].find((row) => row.source_id === sourceId)?.id ?? '';

describe('runImport', () => {
  test('inserts every garment under a new id, with its source id, its attributes and the account as owner', async () => {
    const store = new FakeStore();

    const result = await runImport(plan(), FILE, deps(store));

    expect(result).toEqual({ ok: true, report: { added: { garments: 3, outfits: 1, wears: 2, plans: 1, trips: 1, wishlist: 1 }, alreadyThere: 0, skipped: 0 } });
    const rows = [...store.garments.values()];
    expect(rows.map((row) => row.source_id)).toEqual([id(1), id(2), id(3)]);
    for (const row of rows) {
      expect([id(1), id(2), id(3)]).not.toContain(row.id);
      expect(row.user_id).toBe(USER);
      expect(row).not.toHaveProperty('extraction_status');
      // An imported piece arrives private and with nobody, whatever its household did with it.
      expect(row).not.toHaveProperty('visibility');
      expect(row).not.toHaveProperty('lent_to');
    }
    expect(rows[1]).toMatchObject({ category: 'jeans', price: 129900, currency: 'COP', brand: 'Acme', size: 'M', notes: 'Wide leg', created_at: '2026-11-01T09:00:00+00:00' });
    expect(rows[2]).toMatchObject({ category: null, status: 'donated', sold: true, reviewed_at: null });
  });

  test("queues each garment's photos once, one standing in for a missing other", async () => {
    const store = new FakeStore();
    const run = deps(store);

    await runImport(plan(), FILE, run);

    expect(run.queued).toEqual([
      [newIdOf(store, id(1)), `photos/${id(1)}/full.webp`, `photos/${id(1)}/thumb.webp`],
      [newIdOf(store, id(2)), `photos/${id(2)}/full.webp`, `photos/${id(2)}/full.webp`],
    ]);
  });

  test("rebuilds outfits, their items and the diary on the new garments, with the wear's photo under its new id", async () => {
    const store = new FakeStore();

    await runImport(plan(), FILE, deps(store));

    const outfits = [...store.outfits.values()];
    expect(outfits.map((outfit) => outfit.source_id)).toEqual([id(101), id(102), id(103)]);
    expect(outfits[0]).toMatchObject({ name: 'Fridays', occasion: 'office', score: 82, saved_at: '2026-11-02T08:00:00+00:00' });
    const saved = outfits[0]?.id ?? '';
    expect([...store.items].filter((item) => item.startsWith(saved)).sort()).toEqual([`${saved}:${newIdOf(store, id(1))}`, `${saved}:${newIdOf(store, id(2))}`].sort());
    const wears = [...store.wears.values()];
    expect(wears.map((wear) => [wear.outfit_id, wear.worn_on])).toEqual([
      [outfits[1]?.id, '2026-11-03'],
      [outfits[2]?.id, '2026-11-04'],
    ]);
    expect(wears.map((wear) => wear.photo_updated_at)).toEqual(['now', null]);
    expect(store.photos.get(`wears/${wears[0]?.id ?? ''}/full`)).toEqual(photoBytes(`photos/wears/${id(201)}/full.webp`));
    expect(wears.map((wear) => wear.id)).not.toContain(id(201));
  });

  test('remaps the garment ids inside plans, trips, the wishlist and dismissed combinations', async () => {
    const store = new FakeStore();

    await runImport(plan(), FILE, deps(store));

    const [g1, g2, g3] = [newIdOf(store, id(1)), newIdOf(store, id(2)), newIdOf(store, id(3))];
    expect([...store.plans.values()].map((row) => [row.planned_on, row.garment_ids])).toEqual([['2026-12-12', [g1, g2]]]);
    const trip = [...store.trips.values()][0];
    expect(JSON.stringify(trip?.result)).not.toContain(id(1));
    expect(trip?.result).toMatchObject({ days: [{ garmentIds: [g1, g2] }, { garmentIds: null }], packing: [{ items: [{ garmentId: g1 }] }, { items: [{ garmentId: g2 }] }] });
    const item = [...store.wishlist.values()][0];
    expect(item?.duplicate_ids).toEqual([g2]);
    expect(store.photos.has(`wishlist/${item?.id ?? ''}/thumb`)).toBe(true);
    expect([...store.dismissed]).toEqual([[g1, g3].sort().join(',')]);
  });

  test('skips a plan for a day already past, and a combination that names a garment the file lacks', async () => {
    const store = new FakeStore();
    const lastMonth = plan();
    lastMonth.plans = [{ ...lastMonth.plans[0], id: id(302), plannedOn: '2026-11-12', garmentIds: [id(1), id(2)], occasion: null }];
    lastMonth.dismissed.push([id(1), id(99)]);

    const result = await runImport(lastMonth, FILE, deps(store));

    expect(store.plans.size).toBe(0);
    expect(store.dismissed.size).toBe(1);
    expect(result.ok && result.report.skipped).toBe(2);
  });

  test('resumes after a network failure without duplicates', async () => {
    const store = new FakeStore();
    const saved: { state: ImportState | null } = { state: null };
    store.failAfter = 5;

    const firstRun = deps(store, saved);
    const first = await runImport(plan(), FILE, firstRun);
    expect(first).toEqual({ ok: false, error: 'network' });
    store.failAfter = null;
    const second = deps(store, saved);
    const result = await runImport(plan(), FILE, second);

    expect(result.ok).toBe(true);
    expect(store.garments.size).toBe(3);
    expect(store.outfits.size).toBe(3);
    expect(store.wears.size).toBe(2);
    expect(store.plans.size).toBe(1);
    expect(store.trips.size).toBe(1);
    expect(store.wishlist.size).toBe(1);
    expect([...firstRun.queued, ...second.queued]).toHaveLength(2);
  });

  test('a photo is queued once across an interrupted run and its resume', async () => {
    const store = new FakeStore();
    const saved: { state: ImportState | null } = { state: null };
    const first = deps(store, saved);
    // The two lookups and the garments' insert go through; the outfits' insert fails.
    store.failAfter = 3;
    await runImport(plan(), FILE, first);
    store.failAfter = null;
    const second = deps(store, saved);

    await runImport(plan(), FILE, second);

    expect([...first.queued, ...second.queued].map(([garmentId]) => garmentId).sort()).toEqual([newIdOf(store, id(1)), newIdOf(store, id(2))].sort());
  });

  test('rows another phone imported after the lookup are mapped on conflict, and the rest still go in', async () => {
    const store = new FakeStore();
    const saved: { state: ImportState | null } = { state: null };
    // The lookup runs, then the garments' insert fails.
    store.failAfter = 2;
    await runImport(plan(), FILE, deps(store, saved));
    store.failAfter = null;
    store.garments.set('bbbbbbbb-0000-4000-8000-000000000001', { id: 'bbbbbbbb-0000-4000-8000-000000000001', source_id: id(1) } as Garment);
    store.outfits.set('bbbbbbbb-0000-4000-8000-000000000101', { id: 'bbbbbbbb-0000-4000-8000-000000000101', source_id: id(101) } as Rows['outfit']);
    store.insertOutfits = function (this: FakeStore, rows: readonly Rows['outfit'][]): Promise<void> {
      if (rows.some((row) => [...this.outfits.values()].some((other) => other.id !== row.id && other.source_id === row.source_id))) {
        return Promise.reject(new ImportStoreError('conflict'));
      }
      for (const row of rows) if (!this.outfits.has(row.id)) this.outfits.set(row.id, row);
      return Promise.resolve();
    };

    const result = await runImport(plan(), FILE, deps(store, saved));

    expect(result.ok).toBe(true);
    expect([...store.garments.values()].map((row) => row.source_id).sort()).toEqual([id(1), id(2), id(3)].sort());
    expect([...store.outfits.values()].map((row) => row.source_id).sort()).toEqual([id(101), id(102), id(103)].sort());
    // The saved outfit was the one already there; the two worn ones went in with the diary.
    expect(result.ok && result.report).toMatchObject({ added: { garments: 2, outfits: 0 }, alreadyThere: 2 });
  });

  test('the same file again, with the saved state gone, adds nothing', async () => {
    const store = new FakeStore();
    await runImport(plan(), FILE, deps(store));
    const again = deps(store);

    const result = await runImport(plan(), FILE, again);

    expect(result).toEqual({ ok: true, report: { added: { garments: 0, outfits: 0, wears: 0, plans: 0, trips: 0, wishlist: 0 }, alreadyThere: 9, skipped: 0 } });
    expect(store.garments.size).toBe(3);
    expect(store.wears.size).toBe(2);
    expect(store.trips.size).toBe(1);
    expect(store.wishlist.size).toBe(1);
    expect(again.queued).toEqual([]);
  });

  test('into the account it came from, adds no garment, outfit or wear a second time', async () => {
    const store = new FakeStore();
    for (const n of [1, 2, 3]) store.garments.set(id(n), { id: id(n), source_id: null } as Garment);
    for (const n of [101, 102, 103]) store.outfits.set(id(n), { id: id(n), source_id: null } as Rows['outfit']);
    store.wears.set(id(201), { id: id(201), outfit_id: id(102), worn_on: '2026-11-03' } as Rows['wear']);
    store.wears.set(id(202), { id: id(202), outfit_id: id(103), worn_on: '2026-11-04' } as Rows['wear']);

    await runImport(plan(), FILE, deps(store));

    expect(store.garments.size).toBe(3);
    expect(store.outfits.size).toBe(3);
    expect(store.wears.size).toBe(2);
    expect(store.plans.get([...store.plans.keys()][0] ?? '')?.garment_ids).toEqual([id(1), id(2)]);
  });

  test('skips refused rows and keeps going', async () => {
    const store = new FakeStore();
    store.refuse = (row) => row.source_id === id(2);

    const result = await runImport(plan(), FILE, deps(store));

    expect(result.ok && result.report.skipped).toBeGreaterThanOrEqual(1);
    expect([...store.garments.values()].map((row) => row.source_id)).toEqual([id(1), id(3)]);
    // Each outfit keeps the garments that made it (one each here); the plan, down to one piece, is skipped.
    expect(store.items.size).toBe(3);
    expect(store.plans.size).toBe(0);
    expect(store.wears.size).toBe(2);
  });

  test('a trip over the limit is skipped and the rest continue', async () => {
    const store = new FakeStore();
    store.tripLimit = 0;

    const result = await runImport(plan(), FILE, deps(store));

    expect(result.ok && result.report).toMatchObject({ added: { trips: 0, wishlist: 1 }, skipped: 1 });
  });

  test("another file's saved state is ignored", async () => {
    const store = new FakeStore();
    const saved: { state: ImportState | null } = { state: null };
    // Each run stops after the lookups, so its state stays behind.
    store.failAfter = 2;
    await runImport(plan(), 'other-file', deps(store, saved));
    const stale = saved.state;
    store.calls = 0;

    await runImport(plan(), FILE, deps(store, saved));

    expect(stale?.file).toBe('other-file');
    expect(saved.state?.file).toBe(FILE);
    expect(saved.state?.ids.garments).not.toEqual(stale?.ids.garments);
  });

  test('a photo that cannot be read stops the run unrecorded, and the next run queues it', async () => {
    const store = new FakeStore();
    const saved: { state: ImportState | null } = { state: null };
    const first = deps(store, saved);
    // The archive was closed under the run (the screen left), so reading fails.
    first.readPhoto = (entry) => (entry.includes(id(2)) ? Promise.reject(new Error('closed')) : Promise.resolve(photoBytes(entry)));

    expect(await runImport(plan(), FILE, first)).toEqual({ ok: false, error: 'unknown' });
    expect(saved.state?.queued).not.toContain(id(2));
    expect(saved.state?.done.map(([name]) => name)).not.toContain('garmentPhotos');
    const second = deps(store, saved);
    expect((await runImport(plan(), FILE, second)).ok).toBe(true);

    expect(second.queued.map(([garmentId]) => garmentId)).toEqual([newIdOf(store, id(2))]);
  });

  test('a damaged photo entry is skipped and counted, and the run goes on', async () => {
    const store = new FakeStore();
    const run = deps(store);
    run.readPhoto = (entry) => (entry.includes(id(2)) ? Promise.reject(new ArchiveDamagedError()) : Promise.resolve(photoBytes(entry)));

    const result = await runImport(plan(), FILE, run);

    expect(result.ok && result.report.skipped).toBe(1);
    expect(run.queued.map(([garmentId]) => garmentId)).toEqual([newIdOf(store, id(1))]);
  });

  test('the same file imported again after it finished reports nothing added, from a cleared state', async () => {
    const store = new FakeStore();
    const saved: { state: ImportState | null } = { state: null };
    await runImport(plan(), FILE, deps(store, saved));
    expect(saved.state).toBeNull();

    const again = await runImport(plan(), FILE, deps(store, saved));

    expect(again).toEqual({ ok: true, report: { added: { garments: 0, outfits: 0, wears: 0, plans: 0, trips: 0, wishlist: 0 }, alreadyThere: 9, skipped: 0 } });
  });

  test('rows deleted after an import come back when the same file is imported again', async () => {
    const store = new FakeStore();
    const saved: { state: ImportState | null } = { state: null };
    await runImport(plan(), FILE, deps(store, saved));
    for (const table of [store.garments, store.outfits, store.wears, store.plans, store.trips, store.wishlist]) table.clear();
    store.items.clear();

    const again = await runImport(plan(), FILE, deps(store, saved));

    expect(again.ok && again.report.added).toEqual({ garments: 3, outfits: 1, wears: 2, plans: 1, trips: 1, wishlist: 1 });
    expect(store.garments.size).toBe(3);
  });

  test("a newer export's wears of an outfit already in the account go in; the ones already there don't", async () => {
    const store = new FakeStore();
    await runImport(plan(), FILE, deps(store));
    const newer = plan();
    newer.wears.push({ id: id(203), outfitId: id(102), wornOn: '2026-11-05', occasion: null, score: null, createdAt: '2026-11-05T08:00:00+00:00', photo: { full: false, thumb: false } });

    const result = await runImport(newer, 'newer-file', deps(store));

    expect(result.ok && result.report).toMatchObject({ added: { wears: 1, garments: 0 }, alreadyThere: 9 });
    const outfit102 = [...store.outfits.values()].find((row) => row.source_id === id(102))?.id;
    expect([...store.wears.values()].filter((row) => row.outfit_id === outfit102).map((row) => row.worn_on).sort()).toEqual(['2026-11-03', '2026-11-05']);
  });

  test('a file from an account that imported this one maps back to the original rows (a round trip)', async () => {
    const store = new FakeStore();
    // This account's own rows, which the other account imported under ids of its own.
    for (const n of [1, 2, 3]) store.garments.set(id(n), { id: id(n), source_id: null } as Garment);
    for (const n of [101, 102, 103]) store.outfits.set(id(n), { id: id(n), source_id: null } as Rows['outfit']);
    const back = plan();
    const theirs = (n: number): string => `bbbbbbbb-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
    const rename = (old: string): string => theirs(parseInt(old.slice(-12), 16));
    back.garments = back.garments.map((garment) => ({ ...garment, id: rename(garment.id), sourceId: garment.id }));
    back.outfits = back.outfits.map((outfit) => ({ ...outfit, id: rename(outfit.id), sourceId: outfit.id, garmentIds: outfit.garmentIds.map(rename) }));
    back.wears = back.wears.map((wear) => ({ ...wear, outfitId: rename(wear.outfitId) }));

    const result = await runImport(back, FILE, deps(store));

    expect(result.ok && result.report.added).toMatchObject({ garments: 0, outfits: 0 });
    expect(store.garments.size).toBe(3);
    expect(store.outfits.size).toBe(3);
  });

  test('the report counts saved outfits, as the preview does, and its skipped count includes what the file could not use', async () => {
    const store = new FakeStore();
    const withInvalid = { ...plan(), invalid: 2 };

    const result = await runImport(withInvalid, FILE, deps(store));

    expect(result.ok && result.report.added.outfits).toBe(previewCounts(withInvalid).outfits);
    expect(result.ok && result.report.skipped).toBe(2);
  });

  test('reports progress up to every row', async () => {
    const store = new FakeStore();
    const progress: [number, number][] = [];

    await runImport(plan(), FILE, { ...deps(store), onProgress: (done, total) => progress.push([done, total]) });

    expect(progress.at(-1)).toEqual([12, 12]);
  });
});
