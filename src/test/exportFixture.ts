import type { DataExport } from '../account/accountClient';

/** Ids as Postgres prints them; `id(1)` … `id(n)` are distinct lowercase uuids. */
export const id = (n: number): string => `10000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export const SOURCE_USER = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

const url = (path: string): string => `https://example.test/storage/v1/object/sign/garments/${SOURCE_USER}/${path}?token=t`;

/** A garment row as `export-data` answers it (`select *`). */
/** The source account's household and the member who had garment 1: neither reaches an import. */
export const HOUSEHOLD_ID = '30000000-0000-4000-8000-000000000001';
export const LENT_TO = '30000000-0000-4000-8000-000000000002';

export function garmentRow(n: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: id(n),
    user_id: SOURCE_USER,
    category: 't_shirt',
    colors: ['white'],
    pattern: 'solid',
    material: 'cotton',
    formality: 2,
    seasons: ['summer'],
    warmth: 1,
    fit: 'regular',
    occasions: ['home'],
    uncertain_fields: [],
    extraction_status: 'done',
    reviewed_at: '2026-11-02T10:00:00+00:00',
    status: 'available',
    photo_version: 2,
    wear_count: 1,
    last_worn_at: '2026-11-03T00:00:00+00:00',
    pinned_on: null,
    wears_since_wash: 1,
    washed_at: null,
    laundry_wear_id: null,
    count_from: '2026-11-01T09:00:00+00:00',
    counted_since: '2026-11-01',
    suggest: true,
    price: null,
    currency: null,
    brand: null,
    size: null,
    notes: null,
    sold: false,
    source_id: null,
    created_at: '2026-11-01T09:00:00+00:00',
    updated_at: '2026-11-03T09:00:00+00:00',
    ...overrides,
  };
}

/**
 * A small closet's export: three garments (one priced and sized, one the AI never read), a saved
 * outfit, a worn outfit with its wear (with a photo) and a wear without one, a plan for 2026-12-12,
 * a trip, a wishlist item with photos, a dismissed combination, a phone's push choices and a challenge.
 */
export function exportFixture(): DataExport {
  return {
    exportedAt: '2026-12-11T10:00:00.000Z',
    profile: { user_id: SOURCE_USER, clothing_type: 'feminine', height_cm: 164, waist_cm: 71 },
    garments: [
      // Shared with its household and lent to a member there: the import leaves both out.
      garmentRow(1, { visibility: 'household', lent_to: LENT_TO }),
      garmentRow(2, { category: 'jeans', colors: ['navy', 'blue'], price: 129900, currency: 'COP', brand: 'Acme', size: 'M', notes: 'Wide leg' }),
      garmentRow(3, {
        category: null,
        colors: [],
        pattern: null,
        material: null,
        formality: null,
        seasons: [],
        warmth: null,
        fit: null,
        occasions: [],
        extraction_status: 'failed',
        reviewed_at: null,
        status: 'donated',
        sold: true,
      }),
    ],
    outfits: [
      { id: id(101), user_id: SOURCE_USER, saved_at: '2026-11-02T08:00:00+00:00', created_at: '2026-11-02T08:00:00+00:00', score: 82, name: 'Fridays', occasion: 'office', source_id: null, items: [{ garment_id: id(1) }, { garment_id: id(2) }] },
      { id: id(102), user_id: SOURCE_USER, saved_at: null, created_at: '2026-11-03T08:00:00+00:00', score: null, name: null, occasion: null, source_id: null, items: [{ garment_id: id(1) }, { garment_id: id(2) }] },
      { id: id(103), user_id: SOURCE_USER, saved_at: null, created_at: '2026-11-04T08:00:00+00:00', score: null, name: null, occasion: null, source_id: null, items: [{ garment_id: id(2) }, { garment_id: id(3) }] },
    ],
    wears: [
      { id: id(201), user_id: SOURCE_USER, outfit_id: id(102), worn_on: '2026-11-03', occasion: 'office', score: 75, created_at: '2026-11-03T08:00:00+00:00', photo_updated_at: '2026-11-03T20:00:00+00:00' },
      { id: id(202), user_id: SOURCE_USER, outfit_id: id(103), worn_on: '2026-11-04', occasion: null, score: null, created_at: '2026-11-04T08:00:00+00:00', photo_updated_at: null },
    ],
    dismissedOutfits: [{ user_id: SOURCE_USER, outfit_key: [id(1), id(3)].sort().join(','), created_at: '2026-11-05T09:00:00+00:00' }],
    plannedOutfits: [{ id: id(301), user_id: SOURCE_USER, planned_on: '2026-12-12', garment_ids: [id(1), id(2)], occasion: null, created_at: '2026-12-10T08:00:00+00:00' }],
    savedTrips: [
      {
        id: id(401),
        user_id: SOURCE_USER,
        city: 'Lisbon',
        start_on: '2026-12-20',
        end_on: '2026-12-21',
        occasion: null,
        created_at: '2026-12-10T08:30:00+00:00',
        result: {
          kind: 'ok',
          city: 'Lisbon',
          days: [
            { date: '2026-12-20', weather: null, garmentIds: [id(1), id(2)] },
            { date: '2026-12-21', weather: { tempC: 15, condition: 'rain', band: 'mild', rain: true }, garmentIds: null },
          ],
          packing: [{ slot: 'top', items: [{ garmentId: id(1), days: 1 }] }, { slot: 'bottom', items: [{ garmentId: id(2), days: 1 }] }],
        },
      },
    ],
    pushPreferences: [{ user_id: SOURCE_USER, platform: 'android', review_ready: true, weekly: false, last_review_push_at: null, updated_at: '2026-11-09T09:00:00+00:00' }],
    photos: [
      { garmentId: id(1), full: url(`${id(1)}/full.webp`), thumb: url(`${id(1)}/thumb.webp`) },
      { garmentId: id(2), full: url(`${id(2)}/full.webp`), thumb: null },
    ],
    wearPhotos: [{ wearId: id(201), full: url(`wears/${id(201)}/full.webp`), thumb: url(`wears/${id(201)}/thumb.webp`) }],
    wishlistItems: [
      {
        id: id(501),
        user_id: SOURCE_USER,
        category: 'blazer',
        colors: ['black'],
        pattern: 'solid',
        material: 'wool',
        formality: 4,
        seasons: ['autumn', 'winter'],
        warmth: 2,
        fit: 'fitted',
        occasions: ['office'],
        price: 89.9,
        currency: 'EUR',
        brand: 'Acme',
        note: 'Wait for the sale',
        verdict: 'think',
        duplicate_ids: [id(2)],
        new_outfits: 4,
        checked_at: '2026-12-01T10:00:00+00:00',
        created_at: '2026-12-01T10:00:00+00:00',
        updated_at: '2026-12-01T10:00:00+00:00',
      },
    ],
    wishlistPhotos: [{ itemId: id(501), full: url(`wishlist/${id(501)}/full.webp`), thumb: url(`wishlist/${id(501)}/thumb.webp`) }],
    challenges: [
      { id: id(601), user_id: SOURCE_USER, kind: 'log_days', target: 5, starts_on: '2026-12-07', ends_on: '2026-12-13', paused_at: null, completed_at: null, ended_at: null, created_at: '2026-12-07T09:00:00+00:00' },
    ],
    polls: [
      {
        id: id(701),
        user_id: SOURCE_USER,
        question: 'which_one',
        option_count: 2,
        expires_at: '2026-12-08T09:00:00+00:00',
        closed_at: null,
        created_at: '2026-12-07T09:00:00+00:00',
        options: [{ position: 1, votes: 2 }, { position: 2, votes: 4 }],
      },
    ],
    householdId: HOUSEHOLD_ID,
  };
}
