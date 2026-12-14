// What the app derives from a poll row: its state, the time left, the totals, when it's removed, and the row's checks.
import { leaders, pollChoices, pollFromRow, pollState, removalAt, timeLeft, totalVotes, type Poll } from '../pollModel';

const NOW = Date.parse('2026-12-14T12:00:00Z');
const at = (minutes: number): string => new Date(NOW + minutes * 60 * 1000).toISOString();

const poll = (overrides: Partial<Poll> = {}): Poll => ({
  id: '50000000-0000-4000-8000-000000000001',
  question: 'which_one',
  optionCount: 2,
  expiresAt: at(5 * 60 + 20),
  closedAt: null,
  createdAt: at(-60),
  counts: [3, 5],
  ...overrides,
});

describe('pollState', () => {
  test('open until it expires, ended after, closed once its owner closes it', () => {
    expect(pollState(poll(), NOW)).toBe('open');
    expect(pollState(poll({ expiresAt: at(0) }), NOW)).toBe('ended');
    expect(pollState(poll({ closedAt: at(-1) }), NOW)).toBe('closed');
    expect(pollState(poll({ closedAt: at(-1), expiresAt: at(-30) }), NOW)).toBe('closed');
  });
});

describe('timeLeft', () => {
  test('hours and minutes, the last partial minute counted up', () => {
    expect(timeLeft(poll(), NOW)).toEqual({ hours: 5, minutes: 20 });
    expect(timeLeft(poll({ expiresAt: new Date(NOW + 30_000).toISOString() }), NOW)).toEqual({ hours: 0, minutes: 1 });
  });

  test('none once it ended or closed', () => {
    expect(timeLeft(poll({ expiresAt: at(-1) }), NOW)).toBeNull();
    expect(timeLeft(poll({ closedAt: at(-1) }), NOW)).toBeNull();
  });
});

describe('totals', () => {
  test('the total and the leading options (none before a vote, every tied one)', () => {
    expect(totalVotes(poll())).toBe(8);
    expect(leaders(poll())).toEqual([2]);
    expect(leaders(poll({ counts: [2, 2] }))).toEqual([1, 2]);
    expect(leaders(poll({ counts: [0, 0] }))).toEqual([]);
  });
});

describe('pollChoices', () => {
  test('only saved outfits with a piece still in the closet: the others have nothing to show', () => {
    const inCloset = new Set(['g-1', 'g-2']);
    const saved = [
      { id: 'o-1', garmentIds: ['g-1', 'gone'] },
      { id: 'o-2', garmentIds: ['gone', 'also-gone'] },
      { id: 'o-3', garmentIds: ['g-2'] },
    ];
    expect(pollChoices(saved, (garmentId) => inCloset.has(garmentId)).map(({ id }) => id)).toEqual(['o-1', 'o-3']);
  });
});

describe('removalAt', () => {
  test('7 days after the expiry, when the daily cleanup removes it', () => {
    expect(removalAt(poll({ expiresAt: '2026-12-15T10:00:00.000Z' }))).toBe('2026-12-22T10:00:00.000Z');
  });
});

describe('pollFromRow', () => {
  const row = {
    id: '50000000-0000-4000-8000-000000000001',
    question: 'tonight',
    option_count: 3,
    expires_at: '2026-12-15T10:00:00+00:00',
    closed_at: null,
    created_at: '2026-12-14T10:00:00+00:00',
    options: [
      { position: 2, votes: 4 },
      { position: 1, votes: 1 },
    ],
  };

  test('reads the row, counts in option order and a missing option at 0', () => {
    expect(pollFromRow(row)).toEqual({
      id: row.id,
      question: 'tonight',
      optionCount: 3,
      expiresAt: row.expires_at,
      closedAt: null,
      createdAt: row.created_at,
      counts: [1, 4, 0],
    });
  });

  test.each([
    ['a question this version does not know', { ...row, question: 'which_shoes' }],
    ['five options', { ...row, option_count: 5 }],
    ['options that are not rows', { ...row, options: 'x' }],
    ['a negative count', { ...row, options: [{ position: 1, votes: -1 }] }],
    ['not a row at all', null],
  ])('null for %s', (_label, value) => {
    expect(pollFromRow(value)).toBeNull();
  });
});
