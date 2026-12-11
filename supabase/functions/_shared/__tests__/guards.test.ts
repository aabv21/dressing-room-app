/** @jest-environment node */
// supabase/functions/_shared/__tests__/guards.test.ts
import { isIsoDate } from '../guards.ts';

describe('isIsoDate', () => {
  test('takes a real calendar date written YYYY-MM-DD', () => {
    expect(isIsoDate('2026-11-08')).toBe(true);
    expect(isIsoDate('0001-01-01')).toBe(true);
  });

  test.each([['2026-02-30'], ['2026-1-08'], ['20261108'], [20261108], [null]])('refuses %p', (value) => {
    expect(isIsoDate(value)).toBe(false);
  });

  test('refuses year 0000, which Postgres has no date for', () => {
    expect(isIsoDate('0000-12-31')).toBe(false);
  });
});
