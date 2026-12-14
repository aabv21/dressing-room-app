import { RATING_CONFIG } from '../../../supabase/functions/_shared/rating.ts';
import type { Garment } from '../../closet/garmentRepository';
import { Constants } from '../../lib/database.types';
import { wornShare } from '../../stats/statsModel';
import type { WearWithItems } from '../../stats/wearsRepository';
import { garment } from '../../test/garmentFixture';
import { CHALLENGE_KINDS, type Challenge, type ChallengeKind } from '../challengeKinds';
import { STATS_HISTORY_DAYS } from '../../stats/periods';
import {
  MAX_SPAN_DAYS,
  RECENT_DAYS,
  TOP_RATED_LOOKBACK_DAYS,
  completesAfterEnd,
  TOP_RATED_SCORE,
  challengeProgress,
  challengeState,
  clampTarget,
  daysLeft,
  resumedEnd,
  shownChallenge,
  targetBounds,
  windowDays,
  windowFor,
} from '../challengeRules';

// Midday UTC is the same calendar day in every zone from UTC-11 to UTC+11.
const at = (day: string): string => `${day}T12:00:00.000Z`;

function challenge(overrides: Partial<Challenge> = {}): Challenge {
  return {
    id: 'c-1',
    kind: 'log_days',
    target: 5,
    startsOn: '2026-12-14',
    endsOn: '2026-12-20',
    pausedAt: null,
    completedAt: null,
    endedAt: null,
    ...overrides,
  };
}

let nextWear = 1;
function wear(wornOn: string, garmentIds: string[] = [], score: number | null = null): WearWithItems {
  nextWear += 1;
  return { id: `w-${String(nextWear)}`, wornOn, occasion: null, score, garmentIds };
}

const piece = (id: string, overrides: Partial<Garment> = {}): Garment =>
  garment({ id, extraction_status: 'done', category: 't_shirt', created_at: at('2026-01-10'), ...overrides });

/** The progress of `kind` over the usual week, 2026-12-14 to 2026-12-20. */
const progress = (kind: ChallengeKind, garments: readonly Garment[], wears: readonly WearWithItems[], today = '2026-12-20'): number =>
  challengeProgress({ kind, startsOn: '2026-12-14', endsOn: '2026-12-20' }, garments, wears, today);

const WEEK = { startsOn: '2026-12-14', endsOn: '2026-12-20' };

test("the kinds are the table's enum, in order, and top-rated is the rating's great band", () => {
  expect(CHALLENGE_KINDS).toEqual(Constants.public.Enums.challenge_kind);
  expect(TOP_RATED_SCORE).toBe(RATING_CONFIG.bands.great);
  expect(MAX_SPAN_DAYS).toBe(182);
});

describe('challengeState', () => {
  test('scheduled before its start, running on every day of its window, ended the day after', () => {
    expect(challengeState(challenge({ startsOn: '2026-12-16', endsOn: '2026-12-22' }), '2026-12-14')).toBe('scheduled');
    expect(challengeState(challenge(), '2026-12-14')).toBe('running');
    expect(challengeState(challenge(), '2026-12-20')).toBe('running');
    expect(challengeState(challenge(), '2026-12-21')).toBe('ended');
  });

  test('completed or ended once stamped, whatever the day', () => {
    expect(challengeState(challenge({ completedAt: at('2026-12-15') }), '2026-12-16')).toBe('completed');
    expect(challengeState(challenge({ endedAt: at('2026-12-15') }), '2026-12-16')).toBe('ended');
  });

  test('paused even past its end date, until 182 days after its start have gone by', () => {
    expect(challengeState(challenge({ pausedAt: at('2026-12-16') }), '2026-12-25')).toBe('paused');
    expect(challengeState(challenge({ startsOn: '2026-06-01', endsOn: '2026-06-30', pausedAt: at('2026-06-10') }), '2026-11-30')).toBe('paused');
    expect(challengeState(challenge({ startsOn: '2026-06-01', endsOn: '2026-06-30', pausedAt: at('2026-06-10') }), '2026-12-01')).toBe('ended');
  });
});

describe('shownChallenge', () => {
  test('an open challenge is shown, and nothing when there is none', () => {
    expect(shownChallenge(challenge(), '2026-12-15')).toEqual(challenge());
    expect(shownChallenge(challenge({ pausedAt: at('2026-12-16') }), '2026-12-30')).not.toBeNull();
    expect(shownChallenge(null, '2026-12-15')).toBeNull();
  });

  test('a closed one is shown for 14 days after it closed, then the picker comes back', () => {
    const completed = challenge({ completedAt: at('2026-11-30') });
    expect(shownChallenge(completed, '2026-12-14')).toEqual(completed);
    expect(shownChallenge(completed, '2026-12-15')).toBeNull();
    expect(shownChallenge(challenge({ endedAt: at('2026-11-30') }), '2026-12-15')).toBeNull();
    // A lapsed one closed on its end date.
    expect(shownChallenge(challenge({ startsOn: '2026-11-23', endsOn: '2026-11-30' }), '2026-12-14')).not.toBeNull();
    expect(shownChallenge(challenge({ startsOn: '2026-11-22', endsOn: '2026-11-29' }), '2026-12-14')).toBeNull();
  });
});

describe('challengeProgress', () => {
  test("the window's edges: its first and last days count, the days around them and after today don't", () => {
    const wears = [wear('2026-12-13'), wear('2026-12-14'), wear('2026-12-14'), wear('2026-12-20'), wear('2026-12-21')];
    expect(progress('log_days', [], wears, '2026-12-21')).toBe(2);
    expect(progress('log_days', [], wears, '2026-12-15')).toBe(1);
    expect(progress('log_days', [], wears, '2026-12-13')).toBe(0);
  });

  test('log_days counts distinct days, consecutive or not', () => {
    expect(progress('log_days', [], [wear('2026-12-14'), wear('2026-12-16'), wear('2026-12-19'), wear('2026-12-19')])).toBe(3);
  });

  test("rewear_forgotten: pieces owned for 90 days and unworn in the 90 days before the start, each once", () => {
    const forgotten = piece('a', { created_at: at('2026-08-01') });
    const recent = piece('b', { created_at: at('2026-08-01') });
    const added = piece('c', { created_at: at('2026-11-01') });
    const onTheEdge = piece('d', { created_at: at('2026-09-15') });
    const wornOnTheEdge = piece('e', { created_at: at('2026-01-01') });
    const garments = [forgotten, recent, added, onTheEdge, wornOnTheEdge];
    const wears = [
      wear('2026-09-01', ['a']),
      wear('2026-10-01', ['b']),
      wear('2026-09-15', ['e']),
      wear('2026-12-15', ['a', 'b', 'c', 'd', 'e']),
      wear('2026-12-16', ['a']),
    ];
    expect(progress('rewear_forgotten', garments, wears)).toBe(2);
  });

  test('distinct_outfits still counts what was worn after a piece of it is deleted', () => {
    const wears = [wear('2026-12-14', ['a', 'gone']), wear('2026-12-15', ['gone', 'a']), wear('2026-12-16', ['a'])];
    expect(progress('distinct_outfits', [piece('a')], wears)).toBe(2);
  });

  test('distinct_outfits counts each combination once, in any order, and skips a wear with no pieces', () => {
    const wears = [wear('2026-12-14', ['a', 'b']), wear('2026-12-15', ['b', 'a']), wear('2026-12-16', ['a', 'c']), wear('2026-12-17', [])];
    expect(progress('distinct_outfits', [], wears)).toBe(2);
  });

  test('every_shoe counts distinct shoes worn', () => {
    const garments = [piece('s', { category: 'sneakers' }), piece('b', { category: 'boots' }), piece('j', { category: 'jeans' })];
    const wears = [wear('2026-12-14', ['s', 'j']), wear('2026-12-15', ['b']), wear('2026-12-16', ['b', 'j'])];
    expect(progress('every_shoe', garments, wears)).toBe(2);
  });

  test('top_rated_again looks back 169 days before the start at most, so the loaded year always holds it', () => {
    const wears = [wear('2026-06-27', ['a', 'b'], 95), wear('2026-06-28', ['a', 'c'], 95), wear('2026-12-15', ['b', 'a']), wear('2026-12-15', ['c', 'a'])];
    // 2026-06-28 is 169 days before 2026-12-14; 2026-06-27 is one more.
    expect(progress('top_rated_again', [], wears, '2026-12-15')).toBe(1);
    expect(targetBounds('top_rated_again', WEEK, [], wears)).toEqual({ min: 1, max: 1, step: 1, suggested: 1 });
    expect(TOP_RATED_LOOKBACK_DAYS + MAX_SPAN_DAYS + RECENT_DAYS).toBe(STATS_HISTORY_DAYS);
  });

  test('top_rated_again counts combinations that scored 85 or more on an earlier day', () => {
    const wears = [
      wear('2026-12-01', ['a', 'b'], 90),
      wear('2026-12-01', ['b', 'c'], 84),
      wear('2026-12-15', ['b', 'a']),
      wear('2026-12-15', ['a', 'c'], 92),
      wear('2026-12-15', ['a', 'c'], 92),
      wear('2026-12-16', ['b', 'c']),
      wear('2026-12-17', ['c', 'a']),
    ];
    expect(progress('top_rated_again', [], wears, '2026-12-15')).toBe(1);
    expect(progress('top_rated_again', [], wears, '2026-12-17')).toBe(2);
  });

  test('let_go counts the pieces donated or sold in the window, by the day they left (left_at)', () => {
    const garments = [
      piece('a', { status: 'donated', left_at: at('2026-12-15') }),
      piece('b', { status: 'donated', left_at: at('2026-12-10') }),
      piece('c', { status: 'donated', sold: true, left_at: at('2026-12-16') }),
      piece('d', { status: 'available', updated_at: at('2026-12-15') }),
    ];
    expect(progress('let_go', garments, [])).toBe(2);
    expect(progress('let_go', garments, [], '2026-12-15')).toBe(1);
  });

  test("let_go never counts a piece that left long ago, though a wear's update touched its row today", () => {
    const garments = [piece('a', { status: 'donated', left_at: at('2026-09-15'), updated_at: at('2026-12-15') })];
    expect(progress('let_go', garments, [])).toBe(0);
  });

  test("let_go counts only pieces unworn for 6 months before they left, Stats' unused rule", () => {
    const garments = [
      piece('unworn', { status: 'donated', left_at: at('2026-12-15'), last_worn_at: at('2026-05-01') }),
      piece('worn', { status: 'donated', left_at: at('2026-12-15'), last_worn_at: at('2026-10-01') }),
      piece('new', { status: 'donated', left_at: at('2026-12-15'), created_at: at('2026-09-01') }),
    ];
    expect(progress('let_go', garments, [])).toBe(1);
  });

  test("color_variety counts each worn piece's first three colors once", () => {
    const garments = [
      piece('a', { colors: ['white', 'navy'] }),
      piece('b', { colors: ['white'] }),
      piece('c', { colors: ['red', 'green', 'blue', 'black'] }),
    ];
    expect(progress('color_variety', garments, [wear('2026-12-14', ['a', 'b']), wear('2026-12-15', ['c'])])).toBe(5);
  });

  test("closet_share is Stats' worn share over the window's wears", () => {
    const garments = [piece('a'), piece('b'), piece('c'), piece('d'), piece('x', { status: 'donated' })];
    const inWindow = [wear('2026-12-14', ['a', 'x'])];
    const wears = [...inWindow, wear('2026-12-01', ['b'])];
    expect(progress('closet_share', garments, wears)).toBe(wornShare(garments, inWindow));
    expect(progress('closet_share', garments, wears)).toBe(25);
  });

  test("a donated piece still counts for what it was worn for, but not in closet_share's closet", () => {
    const boots = piece('b', { category: 'boots', status: 'donated', created_at: at('2026-01-01'), colors: ['brown'] });
    const tee = piece('t', { colors: ['white'] });
    const wears = [wear('2026-12-15', ['b'])];
    expect(progress('rewear_forgotten', [boots, tee], wears)).toBe(1);
    expect(progress('every_shoe', [boots, tee], wears)).toBe(1);
    expect(progress('color_variety', [boots, tee], wears)).toBe(1);
    expect(progress('closet_share', [boots, tee], wears)).toBe(0);
  });

  test('a deleted piece counts nowhere it needs the garment', () => {
    const wears = [wear('2026-12-15', ['gone'])];
    for (const kind of ['rewear_forgotten', 'every_shoe', 'color_variety', 'closet_share'] as const) {
      expect(progress(kind, [piece('t')], wears)).toBe(0);
    }
    expect(progress('log_days', [piece('t')], wears)).toBe(1);
  });
});

test('after its end, only a rule counted from wears alone can complete: the rest read today\'s closet', () => {
  expect(CHALLENGE_KINDS.filter(completesAfterEnd)).toEqual(['log_days', 'rewear_forgotten', 'distinct_outfits', 'top_rated_again']);
});

describe('local days in a zone west of UTC', () => {
  const zone = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'America/Bogota';
  });
  afterAll(() => {
    process.env.TZ = zone;
  });

  test('a piece that left at 22:00 on Dec 13 in Bogota (03:00 UTC on Dec 14) left before the window', () => {
    const before = piece('a', { status: 'donated', left_at: '2026-12-14T03:00:00.000Z' });
    const inside = piece('b', { status: 'donated', left_at: '2026-12-14T06:00:00.000Z' });
    expect(progress('let_go', [before, inside], [])).toBe(1);
  });

  test("a piece added at 21:00 on Sep 15 in Bogota was owned 90 days before Dec 14, though it's Sep 16 in UTC", () => {
    const added = piece('a', { created_at: '2026-09-16T02:00:00.000Z' });
    expect(progress('rewear_forgotten', [added], [wear('2026-12-15', ['a'])])).toBe(1);
  });
});

describe('targetBounds', () => {
  test('log_days goes up to the days in the window, half of them suggested', () => {
    expect(targetBounds('log_days', WEEK, [], [])).toEqual({ min: 1, max: 7, step: 1, suggested: 4 });
    expect(targetBounds('log_days', { startsOn: '2026-12-14', endsOn: '2026-12-14' }, [], [])).toEqual({ min: 1, max: 1, step: 1, suggested: 1 });
  });

  test('distinct_outfits goes from 2 to 60, half the days suggested', () => {
    expect(targetBounds('distinct_outfits', WEEK, [], [])).toEqual({ min: 2, max: 60, step: 1, suggested: 4 });
    expect(targetBounds('distinct_outfits', { startsOn: '2026-12-14', endsOn: '2026-12-14' }, [], [])).toEqual({ min: 2, max: 60, step: 1, suggested: 2 });
  });

  test('closet_share goes from 10% to 100% in steps of 10, 30% suggested; an empty closet has none', () => {
    expect(targetBounds('closet_share', WEEK, [piece('a')], [])).toEqual({ min: 10, max: 100, step: 10, suggested: 30 });
    expect(targetBounds('closet_share', WEEK, [], [])).toEqual({ unavailable: 'emptyCloset' });
  });

  test('every_shoe needs two active pairs and suggests them all', () => {
    const shoes = Array.from({ length: 6 }, (_, n) => piece(`s${String(n)}`, { category: 'sneakers' }));
    expect(targetBounds('every_shoe', WEEK, shoes, [])).toEqual({ min: 2, max: 6, step: 1, suggested: 6 });
    expect(targetBounds('every_shoe', WEEK, [shoes[0] ?? piece('x'), piece('d', { category: 'boots', status: 'donated' })], [])).toEqual({
      unavailable: 'fewShoes',
    });
  });

  test('rewear_forgotten goes up to the pieces forgotten at the start', () => {
    const old = (id: string): Garment => piece(id, { created_at: at('2026-01-01') });
    expect(targetBounds('rewear_forgotten', WEEK, [old('a'), old('b'), old('c'), old('d')], [wear('2026-12-01', ['d'])])).toEqual({
      min: 1,
      max: 3,
      step: 1,
      suggested: 3,
    });
    expect(targetBounds('rewear_forgotten', WEEK, [old('d')], [wear('2026-12-01', ['d'])])).toEqual({ unavailable: 'noForgotten' });
  });

  test('top_rated_again goes up to the combinations that scored 85 or more before the start', () => {
    const wears = [wear('2026-12-01', ['a', 'b'], 90), wear('2026-12-02', ['a', 'c'], 88), wear('2026-12-03', ['b', 'c'], 70), wear('2026-12-14', ['c', 'd'], 99)];
    expect(targetBounds('top_rated_again', WEEK, [], wears)).toEqual({ min: 1, max: 2, step: 1, suggested: 2 });
    expect(targetBounds('top_rated_again', WEEK, [], [wear('2026-12-03', ['b', 'c'], 84)])).toEqual({ unavailable: 'noTopRated' });
  });

  test('color_variety goes up to the colors in the active closet, and needs two', () => {
    const garments = [piece('a', { colors: ['white', 'navy'] }), piece('b', { colors: ['white'] }), piece('c', { colors: ['red', 'green', 'blue', 'black'] })];
    expect(targetBounds('color_variety', WEEK, garments, [])).toEqual({ min: 2, max: 5, step: 1, suggested: 5 });
    expect(targetBounds('color_variety', WEEK, [piece('a', { colors: ['white'] })], [])).toEqual({ unavailable: 'fewColors' });
  });

  test('let_go goes up to the active pieces unworn for 6 months at the start, 3 suggested', () => {
    const garments = Array.from({ length: 10 }, (_, n) => piece(`p${String(n)}`));
    expect(targetBounds('let_go', WEEK, garments, [])).toEqual({ min: 1, max: 10, step: 1, suggested: 3 });
    expect(targetBounds('let_go', WEEK, [piece('a'), piece('worn', { last_worn_at: at('2026-11-01') })], [])).toEqual({
      min: 1,
      max: 1,
      step: 1,
      suggested: 1,
    });
    expect(targetBounds('let_go', WEEK, [piece('worn', { last_worn_at: at('2026-11-01') })], [])).toEqual({ unavailable: 'noUnused' });
    expect(targetBounds('let_go', WEEK, [piece('a', { status: 'donated' })], [])).toEqual({ unavailable: 'noUnused' });
  });
});

test('clampTarget keeps a target inside its bounds and on its step', () => {
  const share = { min: 10, max: 100, step: 10, suggested: 30 };
  expect(clampTarget(37, share)).toBe(40);
  expect(clampTarget(0, share)).toBe(10);
  expect(clampTarget(500, share)).toBe(100);
  expect(clampTarget(5, { min: 1, max: 3, step: 1, suggested: 3 })).toBe(3);
});

describe('windows', () => {
  test("this week ends on the coming Sunday and this month on its last day, both from today", () => {
    expect(windowFor('week', '2026-12-14')).toEqual({ startsOn: '2026-12-14', endsOn: '2026-12-20' });
    expect(windowFor('week', '2026-12-20')).toEqual({ startsOn: '2026-12-20', endsOn: '2026-12-20' });
    expect(windowFor('month', '2026-12-14')).toEqual({ startsOn: '2026-12-14', endsOn: '2026-12-31' });
    expect(windowFor('month', '2028-02-10')).toEqual({ startsOn: '2028-02-10', endsOn: '2028-02-29' });
  });

  test('windowDays counts both ends', () => {
    expect(windowDays(WEEK)).toBe(7);
    expect(windowDays({ startsOn: '2026-12-14', endsOn: '2026-12-14' })).toBe(1);
  });
});

describe('resumedEnd', () => {
  test('moves the end later by the whole days it rested', () => {
    expect(resumedEnd(challenge({ pausedAt: at('2026-12-16') }), '2026-12-19')).toBe('2026-12-23');
    expect(resumedEnd(challenge({ pausedAt: at('2026-12-16') }), '2026-12-16')).toBe('2026-12-20');
    expect(resumedEnd(challenge(), '2026-12-19')).toBe('2026-12-20');
  });

  test('a pause that crossed the end gives back the days left when it began', () => {
    // Paused on Dec 18 with 3 days left, resumed on Dec 25: the end moves 7 days, to Dec 27.
    expect(resumedEnd(challenge({ pausedAt: at('2026-12-18') }), '2026-12-25')).toBe('2026-12-27');
  });

  test('never past 182 days after the start', () => {
    expect(resumedEnd(challenge({ startsOn: '2026-07-01', endsOn: '2026-12-25', pausedAt: at('2026-12-01') }), '2026-12-31')).toBe('2026-12-30');
  });
});

test('daysLeft counts today: 1 on the last day', () => {
  expect(daysLeft(challenge(), '2026-12-20')).toBe(1);
  expect(daysLeft(challenge(), '2026-12-18')).toBe(3);
});
