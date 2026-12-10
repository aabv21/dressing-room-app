import { formatResetTime, LOW_QUOTA, quotaLeft, showQuotaLine } from '../quotaRules';

test('what is left never goes under 0, even under a lowered limit', () => {
  expect(quotaLeft({ used: 7, limit: 10, resetsAt: null })).toBe(3);
  expect(quotaLeft({ used: 3, limit: 2, resetsAt: null })).toBe(0);
});

test('the line shows once 3 or fewer are left of a limit above 3', () => {
  expect(LOW_QUOTA).toBe(3);
  expect(showQuotaLine({ used: 6, limit: 10, resetsAt: null })).toBe(false);
  expect(showQuotaLine({ used: 7, limit: 10, resetsAt: null })).toBe(true);
  expect(showQuotaLine({ used: 10, limit: 10, resetsAt: null })).toBe(true);
  expect(showQuotaLine({ used: 2, limit: 5, resetsAt: null })).toBe(true);
  // A 1-a-day kind is spent every day by design; its screen says so on its own.
  expect(showQuotaLine({ used: 1, limit: 1, resetsAt: null })).toBe(false);
});

test('a reset instant reads as the local time of day', () => {
  expect(formatResetTime('2026-12-12T00:00:00+00:00', 'en', 'America/Bogota')).toBe('7:00 PM');
  expect(formatResetTime('2026-12-12T00:00:00+00:00', 'es', 'America/Bogota')).toBe('19:00');
});
