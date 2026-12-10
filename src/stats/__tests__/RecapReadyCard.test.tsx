// Today's one-time offer of last month's recap: when it shows, and that an answer lasts for that month.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { I18nProvider } from '../../i18n/I18nProvider';
import { kvGet, kvRemove, kvSet } from '../../lib/kv';
import { addDays } from '../periods';
import { markRecapSeen, recapCardKey } from '../recapCardFlag';
import { RecapReadyCard } from '../RecapReadyCard';
import { storedWearsKey, storeWears } from '../storedWears';
import { listWears, type WearWithItems } from '../wearsRepository';

const mockUser = { userId: 'user-1' };
const mockFocus = { focused: true };
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useIsFocused: () => mockFocus.focused }));
jest.mock('../../auth/AuthProvider', () => ({ useAuth: () => mockUser }));
jest.mock('../../lib/localDate', () => ({ localDate: () => '2026-12-01' }));
jest.mock('../wearsRepository', () => ({ listWears: jest.fn() }));

const list = jest.mocked(listWears);
const november = (count: number): WearWithItems[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `w-${String(index)}`,
    wornOn: addDays('2026-11-03', index),
    occasion: null,
    score: null,
    garmentIds: ['jeans'],
  }));

const TITLE = 'Your November recap is ready';

async function show(day: string, userId = 'user-1'): Promise<{ unmount: () => Promise<void> }> {
  mockUser.userId = userId;
  const view = await render(
    <I18nProvider>
      <RecapReadyCard userId={userId} day={day} />
    </I18nProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
  return { unmount: async () => view.unmount() };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFocus.focused = true;
  list.mockResolvedValue(november(5));
  kvSet('locale-preference', 'system');
  for (const id of ['user-1', 'user-2']) {
    kvRemove(recapCardKey(id));
    kvRemove(storedWearsKey(id));
  }
});

test.each(['2026-12-01', '2026-12-07'])('on %s, offers last month once it has 5 logged days', async (day) => {
  await show(day);

  expect(list).toHaveBeenCalledWith('2026-11-01', '2026-11-30');
  expect(screen.getByRole('header', { name: TITLE })).toBeOnTheScreen();
});

test('from the 8th on there is no card, and nothing is read', async () => {
  await show('2026-12-08');

  expect(screen.queryByText(TITLE)).toBeNull();
  expect(list).not.toHaveBeenCalled();
});

test('four logged days are not enough', async () => {
  list.mockResolvedValue(november(4));
  await show('2026-12-01');

  expect(screen.queryByText(TITLE)).toBeNull();
});

test('no card while it loads, after a failed read, or while Today is not on screen', async () => {
  list.mockReturnValueOnce(new Promise(() => undefined));
  const loading = await show('2026-12-01');
  expect(screen.queryByText(TITLE)).toBeNull();
  await loading.unmount();

  list.mockRejectedValueOnce(new Error('offline'));
  const failed = await show('2026-12-01');
  expect(screen.queryByText(TITLE)).toBeNull();
  await failed.unmount();

  list.mockClear();
  mockFocus.focused = false;
  await show('2026-12-01');
  expect(list).not.toHaveBeenCalled();
});

test('offline, the stored history is enough to offer it', async () => {
  storeWears('user-1', '2025-11-30', '2026-11-30', november(5));
  list.mockRejectedValue(new Error('offline'));
  await show('2026-12-01');

  expect(screen.getByText(TITLE)).toBeOnTheScreen();
});

test.each([
  ['shows', 5, true],
  ['does not show', 4, false],
])("Stats' year is untouched when the card %s, though it ends before that month", async (_case, count, shown) => {
  storeWears('user-1', '2025-09-20', '2026-09-20', [{ id: 'old', wornOn: '2026-09-01', occasion: null, score: null, garmentIds: ['jeans'] }]);
  const before = kvGet(storedWearsKey('user-1'));
  list.mockResolvedValue(november(count));
  await show('2026-12-01');

  expect(screen.queryByText(TITLE) !== null).toBe(shown);
  expect(list).toHaveBeenCalledTimes(1);
  expect(kvGet(storedWearsKey('user-1'))).toBe(before);
});

test('"No, thanks" hides it for that month, also after a restart, and next month asks again', async () => {
  const first = await show('2026-12-01');
  await fireEvent.press(screen.getByRole('button', { name: 'No, thanks' }));
  expect(screen.queryByText(TITLE)).toBeNull();
  expect(kvGet(recapCardKey('user-1'))).toBe('2026-11');
  await first.unmount();

  list.mockClear();
  const second = await show('2026-12-02');
  expect(screen.queryByText(TITLE)).toBeNull();
  expect(list).not.toHaveBeenCalled();
  await second.unmount();

  list.mockResolvedValue(november(5).map((wear, index) => ({ ...wear, wornOn: addDays('2026-12-03', index) })));
  await show('2027-01-01');
  expect(screen.getByText('Your December recap is ready')).toBeOnTheScreen();
});

test('another account on the phone is asked on its own', async () => {
  markRecapSeen('user-1', '2026-11');
  await show('2026-12-01', 'user-2');

  expect(screen.getByText(TITLE)).toBeOnTheScreen();
});

test('"See it" opens the recap, and the card goes once that month was seen there', async () => {
  await show('2026-12-01');

  await fireEvent.press(screen.getByRole('button', { name: 'See it' }));
  expect(router.push).toHaveBeenCalledWith('/recap');
  expect(screen.getByText(TITLE)).toBeOnTheScreen();

  await act(async () => {
    markRecapSeen('user-1', '2026-11');
    await Promise.resolve();
  });
  expect(screen.queryByText(TITLE)).toBeNull();
});

test('in Spanish', async () => {
  kvSet('locale-preference', 'es');
  await show('2026-12-01');

  expect(screen.getByText('Tu resumen de noviembre está listo')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Verlo' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'No, gracias' })).toBeOnTheScreen();
});
