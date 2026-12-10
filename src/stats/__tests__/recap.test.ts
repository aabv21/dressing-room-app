import type { Garment } from '../../closet/garmentRepository';
import { garment } from '../../test/garmentFixture';
import { addDays, daysBetween } from '../periods';
import { loggedDays, recap, recapPeriod, type RecapPeriod } from '../recap';
import type { WearWithItems } from '../wearsRepository';

const TODAY = '2026-12-10';
const NOVEMBER = recapPeriod('lastMonth', TODAY);
const YEAR = recapPeriod('year', TODAY);
/** What the screen reads: the period and the 90 days before it. */
const historyFrom = (period: RecapPeriod): string => addDays(period.from, -90);

/** Local noon, so the day is the same in every time zone the tests run in. */
const at = (day: string): string => new Date(`${day}T12:00:00`).toISOString();

const piece = (id: string, overrides: Partial<Garment> = {}): Garment =>
  garment({ id, category: 'jeans', colors: ['blue'], created_at: at('2026-01-05'), updated_at: at('2026-01-05'), ...overrides });

let nextWear = 0;
const wear = (wornOn: string, ...garmentIds: string[]): WearWithItems => {
  nextWear += 1;
  return { id: `w-${String(nextWear)}`, wornOn, occasion: null, score: null, garmentIds };
};

/** `count` outfits of `filler`, one every `step` days, so the stretch they span counts as logged. */
const logged = (from: string, count: number, step: number): WearWithItems[] =>
  Array.from({ length: count }, (_, index) => wear(addDays(from, index * step), 'filler'));

const run = (garments: Garment[], wears: WearWithItems[], period: RecapPeriod = NOVEMBER) =>
  recap(garments, wears, period, historyFrom(period));

describe('recapPeriod', () => {
  test.each([
    ['lastMonth', '2026-12-10', '2026-11-01', '2026-11-30', false],
    ['lastMonth', '2027-01-01', '2026-12-01', '2026-12-31', false],
    ['lastMonth', '2028-03-31', '2028-02-01', '2028-02-29', false],
    ['thisMonth', '2026-12-10', '2026-12-01', '2026-12-10', true],
    ['year', '2026-11-30', '2025-01-01', '2025-12-31', false],
    ['year', '2026-12-01', '2026-01-01', '2026-12-01', true],
    ['year', '2026-12-31', '2026-01-01', '2026-12-31', true],
    ['year', '2027-01-01', '2026-01-01', '2026-12-31', false],
  ] as const)('%s on %s is %s to %s (so far: %s)', (kind, today, from, to, soFar) => {
    expect(recapPeriod(kind, today)).toEqual({ kind, from, to, soFar });
  });
});

describe('outfits and days', () => {
  test('two outfits on one day are two outfits and one day; the days before the period are not counted', () => {
    const wears = [wear('2026-11-30', 'a'), wear('2026-11-30', 'a'), wear('2026-11-01', 'a'), wear('2026-10-31', 'a')];

    expect(run([piece('a')], wears)).toMatchObject({ outfits: 3, days: 2 });
    expect(loggedDays(wears, '2026-10-01', '2026-11-30')).toBe(3);
  });

  test('a year of more than 1,000 outfits is counted whole', () => {
    const wears = Array.from({ length: 1400 }, (_, index) => wear(addDays('2026-01-01', index % 340), 'a'));

    expect(run([piece('a')], wears, YEAR)).toMatchObject({ outfits: 1400, days: 340 });
  });
});

describe('what was worn most', () => {
  test('the three most worn in the period, the most worn first', () => {
    const garments = ['a', 'b', 'c', 'd'].map((id) => piece(id));
    const wears = [
      ...[1, 2, 3, 4, 5].map((n) => wear(`2026-11-0${String(n)}`, 'b', 'a')),
      wear('2026-11-06', 'b', 'c', 'd'),
      wear('2026-11-07', 'c', 'd'),
      wear('2026-11-08', 'c'),
      // Before the period: 'd' doesn't overtake 'c'.
      wear('2026-10-30', 'd'),
      wear('2026-10-31', 'd'),
    ];

    expect(run(garments, wears).top.map(({ garment: g, count }) => [g.id, count])).toEqual([
      ['b', 6],
      ['a', 5],
      ['c', 3],
    ]);
  });

  test('a piece worn once was not worn most', () => {
    const wears = [wear('2026-11-01', 'a', 'b'), wear('2026-11-02', 'a'), wear('2026-11-03', 'c')];

    expect(run([piece('a'), piece('b'), piece('c')], wears).top.map(({ garment: g }) => g.id)).toEqual(['a']);
  });

  test('a piece sold since then still counts for the period it was worn in', () => {
    const sold = piece('a', { status: 'donated', sold: true, updated_at: at('2026-12-02') });

    expect(run([sold], [wear('2026-11-01', 'a'), wear('2026-11-02', 'a')]).top).toEqual([{ garment: sold, count: 2 }]);
  });
});

describe('the share of the closet worn', () => {
  const WORN = piece('worn');
  const wears = [wear('2026-11-10', 'worn')];
  const share = (...others: Garment[]) => run([WORN, ...others], wears).closet;

  test('an unworn piece in the closet counts as available', () => {
    expect(share(piece('b'), piece('c'))).toEqual({ worn: 1, total: 3, pct: 33 });
  });

  test('a piece added partway through counts; one added after the period does not', () => {
    expect(share(piece('mid', { created_at: at('2026-11-20') }))?.total).toBe(2);
    expect(share(piece('late', { created_at: at('2026-12-01') }))?.total).toBe(1);
  });

  test("the day a piece was added is the phone's local day, not UTC's", () => {
    const lastEvening = new Date('2026-11-30T23:30:00').toISOString();
    const nextMorning = new Date('2026-12-01T00:30:00').toISOString();

    expect(share(piece('evening', { created_at: lastEvening }))?.total).toBe(2);
    expect(share(piece('morning', { created_at: nextMorning }))?.total).toBe(1);
  });

  test('a piece donated or sold before the period is out; during it or later, it was still there', () => {
    const gone = (updated: string, sold = false) => piece('gone', { status: 'donated', sold, updated_at: at(updated) });

    expect(share(gone('2026-10-31'))?.total).toBe(1);
    expect(share(gone('2026-11-01'))?.total).toBe(2);
    expect(share(gone('2026-11-15', true))?.total).toBe(2);
    expect(share(gone('2026-12-05'))?.total).toBe(2);
  });

  test('a piece worn in the period was available, whatever its dates say', () => {
    const addedLater = piece('later', { created_at: at('2026-12-03') });

    expect(run([WORN, addedLater], [...wears, wear('2026-11-28', 'later')]).closet).toEqual({ worn: 2, total: 2, pct: 100 });
  });

  test('the percentage never rounds to none or all of the closet', () => {
    const closet = Array.from({ length: 300 }, (_, index) => piece(`g-${String(index)}`));
    const allButOne = closet.slice(1).map((g) => g.id);

    expect(run(closet, [wear('2026-11-01', 'g-0')]).closet).toEqual({ worn: 1, total: 300, pct: 1 });
    expect(run(closet, [wear('2026-11-01', ...allButOne)]).closet).toEqual({ worn: 299, total: 300, pct: 99 });
  });

  test('left out when every piece worn was deleted since', () => {
    expect(run([piece('b')], [wear('2026-11-01')]).closet).toBeNull();
  });
});

describe('a piece rediscovered', () => {
  const FILLER = piece('filler');
  /** Five logged days from August 25 to November 1: the 90 days before a wear on November 20 are known. */
  const ACTIVE = logged('2026-08-25', 5, 17);

  test('worn again after 90 days without use; not after 89', () => {
    const back = (lastWorn: string) =>
      run([FILLER, piece('a', { category: 'coat' })], [...ACTIVE, wear(lastWorn, 'a'), wear('2026-11-20', 'a')], NOVEMBER).rediscovered?.id;

    // August 22 to November 19 are the 90 days before the wear.
    expect(back('2026-08-21')).toBe('a');
    expect(back('2026-08-22')).toBeUndefined();
  });

  test('never worn before, it must have been in the closet those 90 days', () => {
    const back = (created: string) =>
      run([FILLER, piece('a', { created_at: at(created) })], [...ACTIVE, wear('2026-11-20', 'a')]).rediscovered?.id;

    expect(back('2026-08-22')).toBe('a');
    expect(back('2026-08-23')).toBeUndefined();
  });

  test('a stretch with almost nothing logged says nothing about the piece', () => {
    const garments = [FILLER, piece('a')];

    expect(run(garments, [...logged('2026-08-25', 4, 20), wear('2026-11-20', 'a')]).rediscovered).toBeNull();
    expect(run(garments, [...logged('2026-08-25', 5, 17), wear('2026-11-20', 'a')]).rediscovered?.id).toBe('a');
  });

  test('logging every third day since August is enough', () => {
    expect(run([FILLER, piece('a')], [...logged('2026-08-03', 36, 3), wear('2026-11-20', 'a')]).rediscovered?.id).toBe('a');
  });

  describe('an account that began logging this month, with clothes added in summer', () => {
    const blazer = piece('blazer', { category: 'blazer', created_at: at('2026-06-01') });

    test.each([
      ['the last month', NOVEMBER, '2026-11-01', '2026-11-06'],
      ['the last month, at its end', NOVEMBER, '2026-11-01', '2026-11-30'],
      ['this month', recapPeriod('thisMonth', TODAY), '2026-12-01', '2026-12-08'],
      ['the year', YEAR, '2026-11-01', '2026-12-09'],
    ])('has nothing rediscovered in %s', (_case, period, began, wornOn) => {
      const daily = logged(began, daysBetween(began, wornOn), 1);

      expect(daily.length).toBeGreaterThanOrEqual(5);
      expect(run([FILLER, blazer], [...daily, wear(wornOn, 'blazer')], period).rediscovered).toBeNull();
    });
  });

  test.each([
    ['first', 'August 22 to September 20', ['2026-09-21', '2026-10-01', '2026-10-10', '2026-10-21', '2026-11-19'], '2026-09-20'],
    ['second', 'September 21 to October 20', ['2026-08-22', '2026-08-30', '2026-09-20', '2026-10-21', '2026-11-19'], '2026-09-21'],
    ['last', 'October 21 to November 19', ['2026-08-22', '2026-09-20', '2026-09-21', '2026-10-01', '2026-10-20'], '2026-10-21'],
  ])('with nothing logged in the %s 30 days (%s), the stretch is unknown', (_third, _span, loggedOn, missing) => {
    const wears = [...loggedOn.map((day) => wear(day, 'filler')), wear('2026-11-20', 'a')];

    expect(run([FILLER, piece('a')], wears).rediscovered).toBeNull();
    expect(run([FILLER, piece('a')], [wear(missing, 'filler'), ...wears]).rediscovered?.id).toBe('a');
  });

  test('a piece that left the closet since is not one to celebrate', () => {
    const donated = piece('a', { status: 'donated', updated_at: at('2026-12-01') });

    expect(run([FILLER, donated], [...ACTIVE, wear('2026-11-20', 'a')]).rediscovered).toBeNull();
  });

  test('not when the history starts inside those 90 days', () => {
    const wears = [...ACTIVE, wear('2026-11-20', 'a')];

    expect(recap([FILLER, piece('a')], wears, NOVEMBER, '2026-08-22').rediscovered?.id).toBe('a');
    expect(recap([FILLER, piece('a')], wears, NOVEMBER, '2026-08-23').rediscovered).toBeNull();
  });

  test('a year finds the gap between two of its own wears, and the longest one wins', () => {
    const wears = [
      ...logged('2026-03-05', 18, 10),
      wear('2026-02-01', 'short', 'long'),
      wear('2026-06-01', 'short'),
      wear('2026-09-01', 'long'),
    ];

    expect(run([FILLER, piece('short'), piece('long')], wears, YEAR).rediscovered?.id).toBe('long');
    expect(run([FILLER, piece('long'), piece('short')], wears, YEAR).rediscovered?.id).toBe('long');
  });

  test('a comeback before the period belongs to another recap', () => {
    const wears = [...logged('2026-07-25', 5, 17), wear('2026-10-20', 'a')];

    expect(recap([FILLER, piece('a')], wears, NOVEMBER, '2026-01-01').rediscovered).toBeNull();
    expect(recap([FILLER, piece('a')], wears, recapPeriod('lastMonth', '2026-11-05'), '2026-01-01').rediscovered?.id).toBe('a');
  });
});

describe('the best cost per wear', () => {
  const priced = (id: string, price: number, currency: string, wear_count: number, overrides: Partial<Garment> = {}) =>
    piece(id, { price, currency, wear_count, ...overrides });

  test('one per currency, never mixed, among the pieces worn in the period', () => {
    const garments = [
      priced('usd-best', 40, 'USD', 20),
      priced('usd', 40, 'USD', 4),
      priced('cop', 120000, 'COP', 10),
      priced('unworn', 1, 'USD', 100),
    ];

    const { costs } = run(garments, [wear('2026-11-01', 'usd-best', 'usd', 'cop')]);

    expect(costs.map(({ currency, garment: g, costPerWear }) => [currency, g.id, costPerWear])).toEqual([
      ['USD', 'usd-best', 2],
      ['COP', 'cop', 12000],
    ]);
  });

  test('none without a price, for a free piece or for one that left the closet', () => {
    const garments = [piece('a'), priced('free', 0, 'USD', 3), priced('sold', 10, 'USD', 5, { status: 'donated', sold: true })];

    expect(run(garments, [wear('2026-11-01', 'a', 'free', 'sold')]).costs).toEqual([]);
  });
});

describe('the month with the most outfits', () => {
  const wears = [wear('2026-03-01', 'a'), wear('2026-03-02', 'a'), wear('2026-05-02', 'a')];

  test('only for a year', () => {
    expect(run([piece('a')], wears, YEAR).bestMonth).toEqual({ month: '2026-03', outfits: 2 });
    expect(run([piece('a')], [wear('2026-11-01', 'a'), wear('2026-11-02', 'a')]).bestMonth).toBeNull();
  });

  test('left out on a tie, or when only one month has outfits', () => {
    expect(run([piece('a')], [...wears, wear('2026-05-03', 'a')], YEAR).bestMonth).toBeNull();
    expect(run([piece('a')], wears.slice(0, 2), YEAR).bestMonth).toBeNull();
  });
});

test('a period with nothing logged has no line at all', () => {
  expect(run([piece('a')], [])).toEqual({ outfits: 0, days: 0, top: [], closet: null, rediscovered: null, costs: [], bestMonth: null });
});
