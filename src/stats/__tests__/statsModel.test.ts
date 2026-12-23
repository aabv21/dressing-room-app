import type { Garment } from '../../closet/garmentRepository';
import {
  activeGarments,
  colorShares,
  costPerWearByCurrency,
  diaryByDay,
  kpis,
  mostWorn,
  slotBalance,
  unusedSixMonths,
  wasUnusedOn,
  wornShare,
} from '../statsModel';
import type { WearWithItems } from '../wearsRepository';

let nextId = 1;

function garment(overrides: Partial<Garment> = {}): Garment {
  const id = overrides.id ?? `g-${String(nextId)}`;
  nextId += 1;
  return {
    id,
    user_id: 'u-1',
    category: 't_shirt',
    colors: ['black'],
    pattern: null,
    material: null,
    formality: null,
    seasons: [],
    warmth: null,
    fit: null,
    occasions: [],
    status: 'available',
    extraction_status: 'done',
    uncertain_fields: [],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    reviewed_at: '2026-01-01T00:00:00Z',
    last_worn_at: null,
    pinned_on: null,
    wears_since_wash: 0,
    visibility: 'private',
    lent_to: null,
    washed_at: null,
    laundry_wear_id: null,
    count_from: '2026-01-01T00:00:00Z',
    counted_since: '2026-01-01',
    suggest: true,
    sold: false,
    left_at: null,
    source_id: null,
    price: null,
    brand: null,
    size: null,
    notes: null,
    currency: null,
    photo_version: 1,
    wear_count: 0,
    ...overrides,
  };
}

function wear(overrides: Partial<WearWithItems> = {}): WearWithItems {
  return { id: `w-${String(nextId++)}`, wornOn: '2026-11-09', occasion: null, score: null, garmentIds: [], ...overrides };
}

beforeEach(() => {
  nextId = 1;
});

describe('activeGarments', () => {
  test('excludes donated garments', () => {
    const g1 = garment({ status: 'available' });
    const g2 = garment({ status: 'donated' });
    const g3 = garment({ status: 'laundry' });
    expect(activeGarments([g1, g2, g3])).toEqual([g1, g3]);
  });
});

describe('kpis', () => {
  test('an empty history gives 0 / 0 / null, and no streak', () => {
    expect(kpis([], [], 'week', '2026-11-09')).toEqual({ wornPct: 0, outfits: 0, avgScore: null });
  });

  test('3 of 10 garments worn gives 30%', () => {
    const garments = Array.from({ length: 10 }, () => garment());
    const wears = garments.slice(0, 3).map((g) => wear({ wornOn: '2026-11-09', garmentIds: [g.id] }));
    expect(kpis(garments, wears, 'week', '2026-11-09').wornPct).toBe(30);
  });

  test('the score mean ignores nulls', () => {
    const wears = [
      wear({ wornOn: '2026-11-09', score: 80 }),
      wear({ wornOn: '2026-11-08', score: null }),
      wear({ wornOn: '2026-11-07', score: 90 }),
    ];
    expect(kpis([], wears, 'week', '2026-11-09').avgScore).toBe(85);
  });

  test('a past day logged later counts on its own day, wherever it lands in the list', () => {
    const before = [wear({ wornOn: '2026-11-09' }), wear({ wornOn: '2026-11-07' }), wear({ wornOn: '2026-11-06' })];
    // A queued wear comes first in the list; its worn day is what counts.
    const after = [wear({ wornOn: '2026-11-08', score: 60 }), ...before];
    expect(kpis([], after, 'week', '2026-11-09')).toMatchObject({ outfits: 4, avgScore: 60 });
    // A past day before the period changes nothing in it.
    expect(kpis([], [...after, wear({ wornOn: '2026-10-20' })], 'week', '2026-11-09').outfits).toBe(4);
  });

  test('donated garments are excluded from the denominator but their wears still count toward outfits', () => {
    const available = garment({ status: 'available' });
    const donated = garment({ status: 'donated' });
    const wears = [wear({ wornOn: '2026-11-09', garmentIds: [donated.id] })];
    const result = kpis([available, donated], wears, 'week', '2026-11-09');
    expect(result.outfits).toBe(1);
    expect(result.wornPct).toBe(0); // the only active garment (`available`) was never worn.
  });

  test('scopes wornPct, outfits and avgScore to the period', () => {
    const wears = [
      wear({ wornOn: '2026-11-09', score: 100 }),
      wear({ wornOn: '2026-10-01', score: 0 }), // outside the week period
    ];
    const result = kpis([], wears, 'week', '2026-11-09');
    expect(result.outfits).toBe(1);
    expect(result.avgScore).toBe(100);
  });
});

describe('wasUnusedOn', () => {
  test('owned more than 6 months before the day and unworn in them, the Unused list\'s rule', () => {
    const old = '2026-01-10T12:00:00.000Z';
    expect(wasUnusedOn(garment({ created_at: old, last_worn_at: null }), '2026-11-09')).toBe(true);
    expect(wasUnusedOn(garment({ created_at: old, last_worn_at: '2026-05-01T00:00:00.000Z' }), '2026-11-09')).toBe(true);
    expect(wasUnusedOn(garment({ created_at: old, last_worn_at: '2026-06-01T00:00:00.000Z' }), '2026-11-09')).toBe(false);
    expect(wasUnusedOn(garment({ created_at: '2026-06-01T12:00:00.000Z', last_worn_at: null }), '2026-11-09')).toBe(false);
  });
});

describe('wornShare', () => {
  test("the share of the active closet the wears touch, rounded like Stats' KPI", () => {
    const garments = Array.from({ length: 3 }, () => garment());
    const wears = [wear({ garmentIds: [garments[0]?.id ?? ''] }), wear({ garmentIds: [garments[0]?.id ?? ''] })];
    expect(wornShare(garments, wears)).toBe(33);
    expect(wornShare(garments, [...wears, wear({ garmentIds: [garments[1]?.id ?? ''] })])).toBe(67);
  });

  test('an empty closet is 0%, and donated pieces count on neither side', () => {
    expect(wornShare([], [wear({ garmentIds: ['gone'] })])).toBe(0);
    const kept = garment();
    const donated = garment({ status: 'donated' });
    expect(wornShare([kept, donated], [wear({ garmentIds: [donated.id] })])).toBe(0);
    expect(wornShare([kept, donated], [wear({ garmentIds: [kept.id, donated.id] })])).toBe(100);
  });
});

describe('mostWorn', () => {
  test('the top 5 by period count, ties broken by name, descending', () => {
    const jeans = garment({ category: 'jeans' });
    const shirt = garment({ category: 'shirt' });
    const tShirt = garment({ category: 't_shirt' });
    const jacket = garment({ category: 'jacket' }); // alphabetically last among the 1-count ties; excluded by limit
    const boots = garment({ category: 'boots' });
    const belt = garment({ category: 'belt' });

    const wears = [
      ...Array.from({ length: 3 }, () => wear({ garmentIds: [jeans.id] })),
      ...Array.from({ length: 2 }, () => wear({ garmentIds: [shirt.id] })),
      ...Array.from({ length: 2 }, () => wear({ garmentIds: [tShirt.id] })), // ties with shirt
      wear({ garmentIds: [jacket.id] }),
      wear({ garmentIds: [boots.id] }),
      wear({ garmentIds: [belt.id] }),
    ];

    const result = mostWorn([jeans, shirt, tShirt, jacket, boots, belt], wears);

    expect(result).toHaveLength(5);
    expect(result[0]).toEqual({ garment: jeans, count: 3 });
    // shirt ('shirt') sorts before t_shirt ('t_shirt') alphabetically on a tie.
    expect(result[1]).toEqual({ garment: shirt, count: 2 });
    expect(result[2]).toEqual({ garment: tShirt, count: 2 });
    // belt < boots < jacket alphabetically, so jacket is the one count-1 garment the limit drops.
    expect(result.map((r) => r.garment.id)).not.toContain(jacket.id);
    expect(result.map((r) => r.garment.id)).toEqual([jeans.id, shirt.id, tShirt.id, belt.id, boots.id]);
  });

  test('a tie within one category is broken by the shown first color', () => {
    const white = garment({ category: 'jeans', colors: ['white'] });
    const black = garment({ category: 'jeans', colors: ['black'] });
    const wears = [wear({ garmentIds: [white.id] }), wear({ garmentIds: [black.id] })];

    const result = mostWorn([white, black], wears);

    expect(result.map((r) => r.garment.id)).toEqual([black.id, white.id]);
  });

  test('excludes donated garments even if worn in the period', () => {
    const donated = garment({ status: 'donated', category: 'jeans' });
    const wears = [wear({ garmentIds: [donated.id] })];
    expect(mostWorn([donated], wears)).toEqual([]);
  });

  test('empty wears gives an empty list', () => {
    expect(mostWorn([garment()], [])).toEqual([]);
  });
});

describe('colorShares', () => {
  test('rounding sums to 100', () => {
    const garments = [
      garment({ colors: ['black'] }),
      garment({ colors: ['black'] }),
      garment({ colors: ['white'] }),
      garment({ colors: ['navy'] }),
    ];
    const shares = colorShares(garments);
    expect(shares.reduce((sum, s) => sum + s.pct, 0)).toBe(100);
  });

  test('an "other" bucket appears after 5 colors', () => {
    const colors: Garment['colors'][number][] = ['black', 'white', 'navy', 'red', 'green', 'gold', 'silver'];
    const garments = colors.map((color) => garment({ colors: [color] }));
    const shares = colorShares(garments);
    expect(shares).toHaveLength(6);
    expect(shares.some((s) => s.color === 'other')).toBe(true);
    expect(shares.reduce((sum, s) => sum + s.pct, 0)).toBe(100);
  });

  test('empty closet gives []', () => {
    expect(colorShares([])).toEqual([]);
  });

  test('excludes donated garments and counts at most 3 colors per garment', () => {
    const donated = garment({ status: 'donated', colors: ['red'] });
    const multi = garment({ colors: ['black', 'white', 'navy', 'red'] }); // red (4th) dropped
    const shares = colorShares([donated, multi]);
    expect(shares.find((s) => s.color === 'red')).toBeUndefined();
    expect(shares).toHaveLength(3);
  });
});

describe('slotBalance', () => {
  test('3 tops, 2 bottoms, 1 dress and 2 shoes gives possible = 14', () => {
    const garments = [
      ...Array.from({ length: 3 }, () => garment({ category: 't_shirt' })),
      ...Array.from({ length: 2 }, () => garment({ category: 'jeans' })),
      garment({ category: 'dress' }),
      ...Array.from({ length: 2 }, () => garment({ category: 'sneakers' })),
    ];
    const balance = slotBalance(garments);
    expect(balance).toMatchObject({ top: 4, bottom: 2, shoes: 2, outerwear: 0, possible: 14 });
  });

  test('the insight picks the slot with the biggest +1 gain', () => {
    // top=3, bottom=2, onePiece=0, shoes=1 → possible = 6*1 = 6.
    // +1 top -> (4*2)*1=8 (+2); +1 bottom -> (3*3)*1=9 (+3); +1 shoes -> (3*2)*2=12 (+6).
    const garments = [
      ...Array.from({ length: 3 }, () => garment({ category: 't_shirt' })),
      ...Array.from({ length: 2 }, () => garment({ category: 'jeans' })),
      garment({ category: 'sneakers' }),
    ];
    const balance = slotBalance(garments);
    expect(balance.insight).toEqual({ slot: 'shoes', from: 6, to: 12 });
  });

  test('a three-way tie picks top', () => {
    // top=1, bottom=1, shoes=1 → possible 1; each +1 gives 2.
    const garments = [garment({ category: 't_shirt' }), garment({ category: 'jeans' }), garment({ category: 'sneakers' })];
    expect(slotBalance(garments).insight).toEqual({ slot: 'top', from: 1, to: 2 });
  });

  test('a top and bottom tie picks top', () => {
    // top=1, bottom=1, shoes=2 → possible 2; +1 top or bottom gives 4, +1 shoes gives 3.
    const garments = [
      garment({ category: 't_shirt' }),
      garment({ category: 'jeans' }),
      ...Array.from({ length: 2 }, () => garment({ category: 'sneakers' })),
    ];
    expect(slotBalance(garments).insight).toEqual({ slot: 'top', from: 2, to: 4 });
  });

  test('no insight when no +1 would add outfits (possible stays at 0)', () => {
    const garments = [garment({ category: 't_shirt' })]; // no bottoms/shoes: possible = 0, and +1 anywhere is still 0
    const balance = slotBalance(garments);
    expect(balance.possible).toBe(0);
    expect(balance.insight).toBeNull();
  });

  test('one-pieces are counted in top and outerwear is tracked separately', () => {
    const garments = [garment({ category: 'dress' }), garment({ category: 'jacket' })];
    const balance = slotBalance(garments);
    expect(balance.top).toBe(1);
    expect(balance.outerwear).toBe(1);
  });

  test('excludes donated garments', () => {
    const garments = [garment({ category: 't_shirt', status: 'donated' })];
    expect(slotBalance(garments).top).toBe(0);
  });
});

describe('unusedSixMonths', () => {
  const today = '2026-11-09';

  test('excludes a donated garment', () => {
    const g = garment({ status: 'donated', created_at: '2026-01-01T00:00:00Z', last_worn_at: null });
    expect(unusedSixMonths([g], today)).toEqual([]);
  });

  test('excludes a recently created garment even if never worn', () => {
    const g = garment({ created_at: '2026-11-01T00:00:00Z', last_worn_at: null });
    expect(unusedSixMonths([g], today)).toEqual([]);
  });

  test('excludes a garment worn recently even if created long ago', () => {
    const g = garment({ created_at: '2025-01-01T00:00:00Z', last_worn_at: '2026-11-01T00:00:00Z' });
    expect(unusedSixMonths([g], today)).toEqual([]);
  });

  test('includes an old, never-worn garment', () => {
    const g = garment({ created_at: '2025-01-01T00:00:00Z', last_worn_at: null });
    expect(unusedSixMonths([g], today)).toEqual([g]);
  });

  test('includes an old garment last worn more than 6 months ago', () => {
    const g = garment({ created_at: '2025-01-01T00:00:00Z', last_worn_at: '2026-01-01T00:00:00Z' });
    expect(unusedSixMonths([g], today)).toEqual([g]);
  });
});

describe('diaryByDay', () => {
  test('groups wears by local day', () => {
    const w1 = wear({ wornOn: '2026-11-09' });
    const w2 = wear({ wornOn: '2026-11-09' });
    const w3 = wear({ wornOn: '2026-11-08' });
    const byDay = diaryByDay([w1, w2, w3]);
    expect(byDay.get('2026-11-09')).toEqual([w1, w2]);
    expect(byDay.get('2026-11-08')).toEqual([w3]);
    expect(byDay.size).toBe(2);
  });

  test('empty history gives an empty map', () => {
    expect(diaryByDay([]).size).toBe(0);
  });
});

describe('costPerWearByCurrency', () => {
  test('the best value is the lowest cost per wear among worn pieces', () => {
    const jeans = garment({ category: 'jeans', price: 60, currency: 'USD', wear_count: 30 });
    const blazer = garment({ category: 'blazer', price: 120, currency: 'USD', wear_count: 4 });
    const groups = costPerWearByCurrency([blazer, jeans]);
    expect(groups).toEqual([{ currency: 'USD', best: { garment: jeans, costPerWear: 2 }, forgotten: null }]);
  });

  test('a never-worn piece is never the best value: it is the forgotten one, the most expensive first', () => {
    const tee = garment({ category: 't_shirt', price: 10, currency: 'USD', wear_count: 0 });
    const coat = garment({ category: 'coat', price: 200, currency: 'USD', wear_count: 0 });
    const jeans = garment({ category: 'jeans', price: 60, currency: 'USD', wear_count: 2 });
    expect(costPerWearByCurrency([tee, coat, jeans])).toEqual([
      { currency: 'USD', best: { garment: jeans, costPerWear: 30 }, forgotten: { garment: coat, price: 200 } },
    ]);
  });

  test('currencies are grouped, never mixed: the most priced pieces first, then by code', () => {
    const copA = garment({ price: 50000, currency: 'COP', wear_count: 5 });
    const copB = garment({ price: 80000, currency: 'COP', wear_count: 0 });
    const usd = garment({ price: 5, currency: 'USD', wear_count: 1 });
    const eur = garment({ price: 1000, currency: 'EUR', wear_count: 0 });
    expect(costPerWearByCurrency([usd, eur, copA, copB])).toEqual([
      { currency: 'COP', best: { garment: copA, costPerWear: 10000 }, forgotten: { garment: copB, price: 80000 } },
      { currency: 'EUR', best: null, forgotten: { garment: eur, price: 1000 } },
      { currency: 'USD', best: { garment: usd, costPerWear: 5 }, forgotten: null },
    ]);
  });

  test('donated and unpriced pieces, and rows cached without the columns, are left out', () => {
    const donated = garment({ price: 1, currency: 'USD', wear_count: 50, status: 'donated' });
    const unpriced = garment({ wear_count: 3 });
    const cached = { ...garment({ wear_count: 3 }), price: undefined, currency: undefined } as unknown as Garment;
    expect(costPerWearByCurrency([donated, unpriced, cached])).toEqual([]);
  });

  test('ties break by what the row shows', () => {
    const shirt = garment({ category: 'shirt', price: 20, currency: 'USD', wear_count: 2 });
    const blouse = garment({ category: 'blouse', price: 20, currency: 'USD', wear_count: 2 });
    expect(costPerWearByCurrency([shirt, blouse])[0]?.best?.garment).toBe(blouse);
  });
});
