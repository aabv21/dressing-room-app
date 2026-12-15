import { translate } from '../../i18n';
import {
  DISPLAY_NAME_MAX,
  extractCode,
  formatCode,
  HOUSEHOLD_NAME_MAX,
  isCodeShape,
  isValidName,
  nameOf,
  normalizeCode,
  parseOverview,
  peersOf,
  type Household,
} from '../householdModel';

const ANA = '11111111-1111-4111-8111-111111111111';
const BEA = '22222222-2222-4222-8222-222222222222';
const OVERVIEW = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Home',
  role: 'owner',
  members: [
    { user_id: ANA, display_name: 'Ana', role: 'owner', joined_at: '2026-12-01T10:00:00+00:00' },
    { user_id: BEA, display_name: 'Bea', role: 'member', joined_at: '2026-12-02T10:00:00+00:00' },
  ],
};
const HOUSEHOLD: Household = {
  id: OVERVIEW.id,
  name: 'Home',
  role: 'owner',
  members: [
    { userId: ANA, displayName: 'Ana', role: 'owner', joinedAt: '2026-12-01T10:00:00+00:00' },
    { userId: BEA, displayName: 'Bea', role: 'member', joinedAt: '2026-12-02T10:00:00+00:00' },
  ],
};

describe('parseOverview', () => {
  test('maps household_overview() to the app’s names', () => {
    expect(parseOverview(OVERVIEW)).toEqual(HOUSEHOLD);
  });

  test('null outside a household', () => {
    expect(parseOverview(null)).toBeNull();
  });

  test.each([
    ['no members', { ...OVERVIEW, members: null }],
    ['an unknown role', { ...OVERVIEW, role: 'admin' }],
    ['a member without a name', { ...OVERVIEW, members: [{ user_id: ANA, role: 'owner', joined_at: '2026-12-01T10:00:00+00:00' }] }],
    ['not an object', 'Home'],
  ])('throws on %s, so the screen says it couldn’t load rather than showing a half household', (_label, value) => {
    expect(() => parseOverview(value)).toThrow();
  });
});

describe('codes', () => {
  test('normalizeCode upper-cases and drops spaces and dashes', () => {
    expect(normalizeCode(' abcd-ef gh ')).toBe('ABCDEFGH');
  });

  test('isCodeShape accepts 8 characters from the unambiguous alphabet only', () => {
    expect(isCodeShape('ABCD2345')).toBe(true);
    expect(isCodeShape('ABCD234')).toBe(false);
    for (const ambiguous of ['ABCD234O', 'ABCD2340', 'ABCD234I', 'ABCD2341', 'ABCD234L']) expect(isCodeShape(ambiguous)).toBe(false);
  });

  test('extractCode finds the code in the whole invite message, pasted from WhatsApp, in English and Spanish', () => {
    for (const locale of ['en', 'es'] as const) {
      for (const name of ['Home', 'Strength', 'Casa García']) {
        const message = translate(locale, 'household.invite.message', { name, code: formatCode('PJ56XYX7') });
        expect(extractCode(message)).toBe('PJ56XYX7');
      }
    }
  });

  test('extractCode reads a code typed loosely, and finds none in anything else', () => {
    expect(extractCode('pj56-xyx7')).toBe('PJ56XYX7');
    expect(extractCode(' PJ56 XYX7 ')).toBe('PJ56XYX7');
    expect(extractCode('PJ56XYX7')).toBe('PJ56XYX7');
    expect(extractCode('ABC10')).toBeNull();
    expect(extractCode('Join the hou')).toBeNull();
  });

  test('formatCode splits it in two for reading aloud', () => {
    expect(formatCode('ABCD2345')).toBe('ABCD-2345');
  });
});

describe('names', () => {
  test('a name is 1 to its limit characters once trimmed, with no control characters', () => {
    expect(isValidName(' Ana ', DISPLAY_NAME_MAX)).toBe(true);
    expect(isValidName('   ', DISPLAY_NAME_MAX)).toBe(false);
    expect(isValidName('x'.repeat(DISPLAY_NAME_MAX + 1), DISPLAY_NAME_MAX)).toBe(false);
    expect(isValidName('x'.repeat(HOUSEHOLD_NAME_MAX), HOUSEHOLD_NAME_MAX)).toBe(true);
    expect(isValidName('Ana\nBea', DISPLAY_NAME_MAX)).toBe(false);
  });

  test('a name with an invisible format character is refused, so one member can’t display as another', () => {
    for (const name of ['Ana\u202Eolle', 'Be\u200Ba', 'A\uFEFFna', 'Bea\u2066', 'Ana\u2028Bea']) expect(isValidName(name, DISPLAY_NAME_MAX)).toBe(false);
  });

  test('peersOf is everyone but me; nameOf finds a member', () => {
    expect(peersOf(HOUSEHOLD, ANA).map((member) => member.userId)).toEqual([BEA]);
    expect(peersOf(null, ANA)).toEqual([]);
    expect(nameOf(HOUSEHOLD, BEA)).toBe('Bea');
    expect(nameOf(HOUSEHOLD, '44444444-4444-4444-8444-444444444444')).toBeNull();
    expect(nameOf(null, BEA)).toBeNull();
  });
});
