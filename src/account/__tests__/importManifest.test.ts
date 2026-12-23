import { exportFixture, garmentRow, HOUSEHOLD_ID, id, LENT_TO } from '../../test/exportFixture';
import { buildManifest, MANIFEST_NAME } from '../archiveManifest';
import { parseManifest, previewCounts, type ImportPlan } from '../importManifest';

type Row = Record<string, unknown>;
type Manifest = Record<string, unknown> & {
  garments: Row[];
  outfits: Row[];
  wears: Row[];
  plannedOutfits: Row[];
  savedTrips: Row[];
  wishlistItems: Row[];
  dismissedOutfits: Row[];
  photos: Row[];
};

/** A valid manifest, as JSON would bring it back, and the names its ZIP holds. */
function valid(): { manifest: Manifest; entries: Set<string> } {
  const { manifest, downloads } = buildManifest(exportFixture());
  return {
    manifest: JSON.parse(JSON.stringify(manifest)) as Manifest,
    entries: new Set([MANIFEST_NAME, ...downloads.map((download) => download.entry)]),
  };
}

function parsed(manifest: unknown, entries: ReadonlySet<string>): ImportPlan {
  const result = parseManifest(manifest, entries);
  if (!result.ok) throw new Error(result.error);
  return result.plan;
}

describe('parseManifest', () => {
  test('reads every section of a valid export into typed rows', () => {
    const { manifest, entries } = valid();

    const plan = parsed(manifest, entries);

    expect(plan.invalid).toBe(0);
    expect(plan.exportedAt).toBe('2026-12-11T10:00:00.000Z');
    expect(plan.garments.map((garment) => [garment.id, garment.photo])).toEqual([
      [id(1), { full: true, thumb: true }],
      [id(2), { full: true, thumb: false }],
      [id(3), { full: false, thumb: false }],
    ]);
    expect(plan.garments[1]).toEqual({
      id: id(2),
      sourceId: null,
      attributes: {
        category: 'jeans',
        colors: ['navy', 'blue'],
        pattern: 'solid',
        material: 'cotton',
        formality: 2,
        seasons: ['summer'],
        warmth: 1,
        fit: 'regular',
        occasions: ['home'],
      },
      status: 'available',
      sold: false,
      suggest: true,
      reviewedAt: '2026-11-02T10:00:00+00:00',
      createdAt: '2026-11-01T09:00:00+00:00',
      price: 129900,
      currency: 'COP',
      brand: 'Acme',
      size: 'M',
      notes: 'Wide leg',
      photo: { full: true, thumb: false },
    });
    expect(plan.garments[2]?.attributes.category).toBeNull();
    expect(plan.garments[2]?.status).toBe('donated');
    expect(plan.outfits.map((outfit) => outfit.id)).toEqual([id(101), id(102), id(103)]);
    expect(plan.outfits[0]).toEqual({
      id: id(101),
      sourceId: null,
      savedAt: '2026-11-02T08:00:00+00:00',
      createdAt: '2026-11-02T08:00:00+00:00',
      score: 82,
      name: 'Fridays',
      occasion: 'office',
      garmentIds: [id(1), id(2)],
    });
    expect(plan.wears.map((wear) => [wear.id, wear.outfitId, wear.photo])).toEqual([
      [id(201), id(102), { full: true, thumb: true }],
      [id(202), id(103), { full: false, thumb: false }],
    ]);
    expect(plan.plans).toEqual([{ id: id(301), plannedOn: '2026-12-12', garmentIds: [id(1), id(2)], occasion: null }]);
    expect(plan.trips.map((trip) => [trip.id, trip.city, trip.startOn, trip.endOn])).toEqual([[id(401), 'Lisbon', '2026-12-20', '2026-12-21']]);
    expect(plan.wishlist.map((item) => [item.id, item.attributes.category, item.duplicateIds, item.photo])).toEqual([
      [id(501), 'blazer', [id(2)], { full: true, thumb: true }],
    ]);
    expect(plan.dismissed).toEqual([[id(1), id(3)].sort()]);
  });

  test('counts what the preview shows', () => {
    const { manifest, entries } = valid();

    expect(previewCounts(parsed(manifest, entries))).toEqual({ garments: 3, outfits: 1, wears: 2, plans: 1, trips: 1, wishlist: 1, photos: 4 });
  });

  test("a file's challenges are left out of the import: nothing in the plan or the preview names them", () => {
    const { manifest, entries } = valid();
    expect(manifest.challenges).toEqual([expect.objectContaining({ id: id(601), kind: 'log_days' })]);

    const plan = parsed(manifest, entries);

    expect(plan.invalid).toBe(0);
    expect(Object.keys(plan).sort()).toEqual(['dismissed', 'exportedAt', 'garments', 'invalid', 'outfits', 'plans', 'trips', 'wears', 'wishlist']);
    expect(JSON.stringify(plan)).not.toContain(id(601));
    expect(previewCounts(plan)).toEqual({ garments: 3, outfits: 1, wears: 2, plans: 1, trips: 1, wishlist: 1, photos: 4 });
  });

  test("a file's household is left out: neither its id nor a garment's sharing or lending reaches the plan", () => {
    const { manifest, entries } = valid();
    expect(manifest.householdId).toBe(HOUSEHOLD_ID);

    const plan = parsed(manifest, entries);

    expect(plan.invalid).toBe(0);
    expect(JSON.stringify(plan)).not.toContain(HOUSEHOLD_ID);
    expect(JSON.stringify(plan)).not.toContain(LENT_TO);
    expect(JSON.stringify(plan)).not.toContain('visibility');
  });

  test('a newer format asks for an update, and anything else is not an export', () => {
    const { manifest, entries } = valid();

    expect(parseManifest({ ...manifest, formatVersion: 3 }, entries)).toEqual({ ok: false, error: 'newerVersion' });
    expect(parseManifest({ ...manifest, formatVersion: undefined }, entries)).toEqual({ ok: false, error: 'notExport' });
    expect(parseManifest({ ...manifest, formatVersion: '2' }, entries)).toEqual({ ok: false, error: 'notExport' });
    expect(parseManifest({ ...manifest, garments: undefined }, entries)).toEqual({ ok: false, error: 'notExport' });
    expect(parseManifest({ ...manifest, wears: {} }, entries)).toEqual({ ok: false, error: 'notExport' });
    expect(parseManifest([], entries)).toEqual({ ok: false, error: 'notExport' });
    expect(parseManifest(null, entries)).toEqual({ ok: false, error: 'notExport' });
  });

  test('a JSON-only export (no format version, photo links) is not an import file', () => {
    expect(parseManifest(JSON.parse(JSON.stringify(exportFixture())), new Set([MANIFEST_NAME]))).toEqual({ ok: false, error: 'notExport' });
  });

  const garmentCases: [string, Row][] = [
    ['an id that is not a uuid', { id: 'garment-1' }],
    ['an uppercase id', { id: 'ABCDEF00-0000-4000-8000-000000000001' }],
    ['a category outside the catalog', { category: 'cape' }],
    ['four colors', { colors: ['white', 'black', 'navy', 'red'] }],
    ['a formality of 6', { formality: 6 }],
    ['a warmth of 0', { warmth: 0 }],
    ['a season outside the catalog', { seasons: ['monsoon'] }],
    ['a status outside the enum', { status: 'lost' }],
    ['sold while available', { sold: true }],
    ['a suggest that is not a boolean', { suggest: 'yes' }],
    ['a review time that is not a timestamp', { reviewed_at: 'yesterday' }],
    ['no creation time', { created_at: undefined }],
    ['a negative price', { price: -1, currency: 'USD' }],
    ['a price without its currency', { price: 10, currency: null }],
    ['a lowercase currency', { price: 10, currency: 'eur' }],
    ['an empty brand', { brand: '' }],
    ['a 61-character brand', { brand: 'b'.repeat(61) }],
    ['a 21-character size', { size: 's'.repeat(21) }],
    ['501 characters of notes', { notes: 'n'.repeat(501) }],
  ];
  test.each(garmentCases)('drops a garment with %s, and only that garment', (_, change) => {
    const { manifest, entries } = valid();
    manifest.garments.push(garmentRow(9, change));

    const plan = parsed(manifest, entries);

    expect(plan.garments.map((garment) => garment.id)).toEqual([id(1), id(2), id(3)]);
    expect(plan.invalid).toBe(1);
  });

  test('drops a second garment with the same id', () => {
    const { manifest, entries } = valid();
    manifest.garments.push(garmentRow(1, { category: 'shirt' }));

    const plan = parsed(manifest, entries);

    expect(plan.garments.filter((garment) => garment.id === id(1)).map((garment) => garment.attributes.category)).toEqual(['t_shirt']);
    expect(plan.invalid).toBe(1);
  });

  const savedOutfit = (change: Row): Row => ({
    id: id(109),
    saved_at: '2026-11-02T08:00:00+00:00',
    created_at: '2026-11-02T08:00:00+00:00',
    score: null,
    name: null,
    occasion: null,
    items: [{ garment_id: id(1) }, { garment_id: id(2) }],
    ...change,
  });
  test.each([
    ['a name padded with spaces', { name: ' Fridays ' }],
    ['a 41-character name', { name: 'n'.repeat(41) }],
    ['a score of 101', { score: 101 }],
    ['an occasion outside the enum', { occasion: 'party' }],
    ['no items', { items: [] }],
    ['an item that is not a uuid', { items: [{ garment_id: id(1) }, { garment_id: 'x' }] }],
    ['seven items', { items: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ garment_id: id(n) })) }],
    ['the same garment twice', { items: [{ garment_id: id(1) }, { garment_id: id(1) }] }],
    ['a saved time that is not a timestamp', { saved_at: 'soon' }],
  ] as [string, Row][])('drops an outfit with %s', (_, change) => {
    const { manifest, entries } = valid();
    manifest.outfits.push(savedOutfit(change));

    const plan = parsed(manifest, entries);

    expect(plan.outfits.map((outfit) => outfit.id)).not.toContain(id(109));
    expect(plan.invalid).toBe(1);
  });

  test('keeps a worn outfit only for a wear it carries, and drops an unsaved one no wear names', () => {
    const { manifest, entries } = valid();
    manifest.outfits.push(savedOutfit({ id: id(110), saved_at: null }));

    const plan = parsed(manifest, entries);

    expect(plan.outfits.map((outfit) => outfit.id)).not.toContain(id(110));
    expect(plan.invalid).toBe(0);
  });

  const wear = (change: Row): Row => ({
    id: id(209),
    outfit_id: id(102),
    worn_on: '2026-11-05',
    occasion: null,
    score: null,
    created_at: '2026-11-05T08:00:00+00:00',
    photo_updated_at: null,
    ...change,
  });
  test.each([
    ['an outfit the file does not hold', { outfit_id: id(199) }],
    ['a day that does not exist', { worn_on: '2026-02-30' }],
    ['a score that is not a whole number', { score: 1.5 }],
    ['a day after the one it was logged on', { worn_on: '2026-11-07' }],
  ] as [string, Row][])('drops a wear with %s', (_, change) => {
    const { manifest, entries } = valid();
    manifest.wears.push(wear(change));

    const plan = parsed(manifest, entries);

    expect(plan.wears.map((row) => row.id)).not.toContain(id(209));
    expect(plan.invalid).toBe(1);
  });

  test.each([
    ['one garment', { garment_ids: [id(1)] }],
    ['the same garment twice', { garment_ids: [id(1), id(1)] }],
    ['a day that is not a date', { planned_on: 'tomorrow' }],
  ] as [string, Row][])('drops a plan with %s', (_, change) => {
    const { manifest, entries } = valid();
    manifest.plannedOutfits.push({ id: id(309), planned_on: '2026-12-13', garment_ids: [id(1), id(2)], occasion: null, ...change });

    expect(parsed(manifest, entries).invalid).toBe(1);
  });

  test.each([
    ['an empty city', { city: '  ' }],
    ['an end before its start', { start_on: '2026-12-21', end_on: '2026-12-20' }],
    ['eleven days', { start_on: '2026-12-01', end_on: '2026-12-11' }],
    ['a plan this app cannot show', { result: { kind: 'weird' } }],
  ] as [string, Row][])('drops a trip with %s', (_, change) => {
    const { manifest, entries } = valid();
    manifest.savedTrips.push({ ...manifest.savedTrips[0], id: id(409), ...change });

    const plan = parsed(manifest, entries);

    expect(plan.trips.map((trip) => trip.id)).toEqual([id(401)]);
    expect(plan.invalid).toBe(1);
  });

  test.each([
    ['no category', { category: null }],
    ['a verdict outside the enum', { verdict: 'maybe' }],
    ['four duplicates', { duplicate_ids: [id(1), id(2), id(3), id(4)] }],
    ['a negative outfit count', { new_outfits: -1 }],
    ['a 201-character note', { note: 'n'.repeat(201) }],
  ] as [string, Row][])('drops a wishlist item with %s', (_, change) => {
    const { manifest, entries } = valid();
    manifest.wishlistItems.push({ ...manifest.wishlistItems[0], id: id(509), ...change });

    const plan = parsed(manifest, entries);

    expect(plan.wishlist.map((item) => item.id)).toEqual([id(501)]);
    expect(plan.invalid).toBe(1);
  });

  test.each([['one id', id(1)], ['an uppercase id', `ABCDEF00-0000-4000-8000-000000000001,${id(2)}`], ['seven ids', [1, 2, 3, 4, 5, 6, 7].map(id).join(',')]])(
    'drops a dismissed combination with %s',
    (_, key) => {
      const { manifest, entries } = valid();
      manifest.dismissedOutfits.push({ outfit_key: key });

      expect(parsed(manifest, entries).invalid).toBe(1);
    },
  );

  test("counts a photo only under its own canonical name, and only when the file holds it", () => {
    const { manifest, entries } = valid();
    manifest.photos = [
      { garmentId: id(1), full: `photos/${id(2)}/full.webp`, thumb: `photos/${id(1)}/thumb.webp` },
      { garmentId: id(2), full: `photos/${id(2)}/full.webp`, thumb: null },
    ];
    entries.delete(`photos/${id(1)}/thumb.webp`);

    const plan = parsed(manifest, entries);

    expect(plan.garments.map((garment) => garment.photo)).toEqual([
      { full: false, thumb: false },
      { full: true, thumb: false },
      { full: false, thumb: false },
    ]);
  });

  test("carries a garment's and an outfit's own source id, so a round trip finds the original rows", () => {
    const { manifest, entries } = valid();
    manifest.garments[0] = { ...manifest.garments[0], source_id: id(901) };
    manifest.outfits[0] = { ...manifest.outfits[0], source_id: id(902) };

    const plan = parsed(manifest, entries);

    expect(plan.garments.map((garment) => garment.sourceId)).toEqual([id(901), null, null]);
    expect(plan.outfits[0]?.sourceId).toBe(id(902));
  });

  test('drops a garment whose source id is not a uuid', () => {
    const { manifest, entries } = valid();
    manifest.garments.push(garmentRow(9, { source_id: 'x' }));

    expect(parsed(manifest, entries).invalid).toBe(1);
  });

  test('ignores fields an export never writes, and never copies them', () => {
    const { manifest, entries } = valid();
    const first = manifest.garments[0] ?? {};
    manifest.garments[0] = { ...first, extraction_status: 'pending', wear_count: 999, user_id: 'someone-else', is_admin: true };

    const plan = parsed(manifest, entries);

    expect(plan.garments[0]).not.toHaveProperty('wear_count');
    expect(JSON.stringify(plan)).not.toContain('someone-else');
    expect(JSON.stringify(plan)).not.toContain('is_admin');
  });

  test('a __proto__ key in the file pollutes nothing', () => {
    const { entries } = valid();
    const text = JSON.stringify(valid().manifest).replace('"garments":[', '"__proto__":{"polluted":true},"garments":[{"__proto__":{"polluted":true}},');

    const plan = parsed(JSON.parse(text), entries);

    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(plan.invalid).toBe(1);
  });
});
