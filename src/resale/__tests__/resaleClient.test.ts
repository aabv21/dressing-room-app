import { isResaleDraftResponse } from '../resaleClient';

jest.mock('../../lib/supabase', () => ({ supabase: {} }));

const DRAFT = { kind: 'ok', title: 'Navy straight jeans', lines: ['One.', 'Two.'] };

test('accepts a draft this version can show', () => {
  expect(isResaleDraftResponse(DRAFT)).toBe(true);
});

test.each([
  ['a title over 60 characters', { ...DRAFT, title: 'x'.repeat(61) }],
  ['an empty title', { ...DRAFT, title: '' }],
  ['one line', { ...DRAFT, lines: ['One.'] }],
  ['a line that is no text', { ...DRAFT, lines: ['One.', 2] }],
  ['another kind', { ...DRAFT, kind: 'later' }],
  ['nothing', null],
])('refuses %s', (_label, value) => {
  expect(isResaleDraftResponse(value)).toBe(false);
});
