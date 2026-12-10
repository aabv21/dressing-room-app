// The recap screen: the periods, each line and when it's left out, too few days, offline, and Spanish.
// The closet is a small external store whose `refresh` can change it, as the real provider's does.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import type { ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import RecapScreen from '../app/recap';
import type { Garment } from '../closet/garmentRepository';
import { I18nProvider } from '../i18n/I18nProvider';
import { kvGet, kvRemove, kvSet } from '../lib/kv';
import { enqueueWear, wearQueueKey } from '../outfits/wearQueue';
import { addDays } from '../stats/periods';
import { recapCardKey } from '../stats/recapCardFlag';
import { storedWearsKey, storeWears } from '../stats/storedWears';
import { listWears, type WearWithItems } from '../stats/wearsRepository';
import { garment } from '../test/garmentFixture';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useIsFocused: () => true,
}));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../stats/wearsRepository', () => ({ listWears: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- the share sheet reads Reduce Motion; see src/test/reanimatedMock.ts's module doc
jest.mock('react-native-reanimated', () => require('../test/reanimatedMock'));

// "Today" is fixed; a given moment still goes through the real conversion.
const mockClock = { today: '2026-12-10' };
jest.mock('../lib/localDate', () => {
  const { localDate } = jest.requireActual<typeof import('../lib/localDate')>('../lib/localDate');
  return { localDate: (now?: Date) => (now === undefined ? mockClock.today : localDate(now)) };
});

type ClosetState = { garments: Garment[]; thumbUrls: Map<string, string>; status: 'loading' | 'ready' | 'offline' };
const mockCloset: { state: ClosetState; listeners: Set<() => void>; refresh: jest.Mock<Promise<void>, []> } = {
  state: { garments: [], thumbUrls: new Map(), status: 'ready' },
  listeners: new Set(),
  refresh: jest.fn(() => Promise.resolve()),
};
function setCloset(patch: Partial<ClosetState>): void {
  mockCloset.state = { ...mockCloset.state, ...patch };
  for (const listener of mockCloset.listeners) listener();
}
jest.mock('../closet/ClosetProvider', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock()'s factory can only reference globals (incl. `require`)
  const { useSyncExternalStore } = require('react') as typeof import('react');
  const subscribe = (listener: () => void) => {
    mockCloset.listeners.add(listener);
    return () => {
      mockCloset.listeners.delete(listener);
    };
  };
  return {
    useCloset: () => ({ ...useSyncExternalStore(subscribe, () => mockCloset.state), refresh: mockCloset.refresh }),
  };
});

const mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockWindow }));

const at = (day: string): string => new Date(`${day}T12:00:00`).toISOString();
const piece = (id: string, overrides: Partial<Garment>): Garment =>
  garment({ id, extraction_status: 'done', created_at: at('2026-01-05'), updated_at: at('2026-01-05'), ...overrides });

const JEANS = piece('jeans', { category: 'jeans', colors: ['blue'], price: 40, currency: 'USD', wear_count: 20 });
const BLOUSE = piece('blouse', { category: 'blouse', colors: ['white'] });
const COAT = piece('coat', { category: 'coat', colors: ['green'] });
const SKIRT = piece('skirt', { category: 'skirt', colors: ['camel'] });
const CLOSET = [JEANS, BLOUSE, COAT, SKIRT];

const wear = (wornOn: string, ...garmentIds: string[]): WearWithItems => ({
  id: `${wornOn}-${garmentIds.join('-')}`,
  wornOn,
  occasion: null,
  score: null,
  garmentIds,
});
const days = (from: string, count: number): string[] => Array.from({ length: count }, (_, index) => addDays(from, index));

/** Six November days with the jeans, five with the blouse and one with the coat, unused since it was added; five days before, from August on. */
const HISTORY: WearWithItems[] = [
  wear('2026-11-20', 'jeans', 'coat'),
  ...days('2026-11-02', 5).map((day) => wear(day, 'jeans', 'blouse')),
  ...['2026-10-25', '2026-10-05', '2026-09-25', '2026-09-05', '2026-08-25'].map((day) => wear(day, 'jeans')),
];

const list = jest.mocked(listWears);
/** As the server answers: only the asked range. */
const answer = (wears: WearWithItems[]) =>
  list.mockImplementation((from, to) => Promise.resolve(wears.filter(({ wornOn }) => wornOn >= from && wornOn <= to)));

beforeEach(() => {
  jest.clearAllMocks();
  mockClock.today = '2026-12-10';
  mockWindow.fontScale = 1;
  mockCloset.refresh.mockImplementation(() => Promise.resolve());
  setCloset({ garments: CLOSET, thumbUrls: new Map(), status: 'ready' });
  answer(HISTORY);
  jest.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
  jest.mocked(Sharing.shareAsync).mockResolvedValue(undefined);
  kvRemove(storedWearsKey('user-1'));
  kvRemove(wearQueueKey('user-1'));
  kvRemove(recapCardKey('user-1'));
  kvSet('locale-preference', 'system');
});

async function open(wrapper?: (node: ReactNode) => React.JSX.Element): Promise<void> {
  await render(wrapper === undefined ? <RecapScreen /> : wrapper(<RecapScreen />));
  await act(async () => {
    await Promise.resolve();
  });
}
const shareButton = () => screen.queryByRole('button', { name: 'Share' });
const pick = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));

describe('a month', () => {
  test('opens on the last complete month, reading the 90 days before it too', async () => {
    await open();

    expect(list).toHaveBeenCalledWith('2026-08-03', '2026-11-30');
    expect(screen.getByRole('radio', { name: 'November 2026' })).toBeSelected();
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeOnTheScreen();
  });

  test('each figure is one element a screen reader reads as a sentence', async () => {
    await open();

    expect(screen.getByLabelText('You logged 6 outfits on 6 days.')).toBeOnTheScreen();
    // The two tiles inside it would be read again, one by one, on Android.
    expect(screen.queryByLabelText('6 outfits logged')).toBeNull();
    expect(screen.getByLabelText('You wore this 6 times: Jeans · Blue.')).toBeOnTheScreen();
    expect(screen.getByLabelText('You wore this 5 times: Blouse · White.')).toBeOnTheScreen();
    expect(screen.getByText('You wore 75% of the pieces you had in November: 3 of 4.')).toBeOnTheScreen();
    expect(screen.getByText('Back after 90 days or more without use: Coat · Green.')).toBeOnTheScreen();
    expect(screen.getByText('Best cost per wear to date, among what you wore in November: Jeans · Blue, $2.00.')).toBeOnTheScreen();
    expect(screen.getByText('Only you see this: the image leaves it out.')).toBeOnTheScreen();
  });

  test('a line with nothing honest to say is left out', async () => {
    setCloset({ garments: [piece('tee', { category: 't_shirt', colors: ['black'] }), ...CLOSET.map((g) => ({ ...g, price: null, currency: null }))] });
    answer(days('2026-11-02', 5).map((day, index) => wear(day, ['tee', 'jeans', 'blouse', 'coat', 'skirt'].at(index) ?? '')));

    await open();

    expect(screen.getByLabelText('You logged 5 outfits on 5 days.')).toBeOnTheScreen();
    expect(screen.getByText('You wore 100% of the pieces you had in November: 5 of 5.')).toBeOnTheScreen();
    expect(screen.queryByText('What you wore most')).toBeNull();
    expect(screen.queryByText(/^Back after/)).toBeNull();
    expect(screen.queryByText(/cost per wear/)).toBeNull();
    expect(screen.queryByText('Only you see this: the image leaves it out.')).toBeNull();
    expect(screen.queryByText(/^Your month with the most outfits/)).toBeNull();
  });

  test('the current month is there as "so far"', async () => {
    answer([...days('2026-12-01', 6).map((day) => wear(day, 'jeans')), ...HISTORY]);
    await open();

    await pick('December 2026 so far');

    expect(await screen.findByLabelText('You logged 6 outfits on 6 days.')).toBeOnTheScreen();
    expect(list).toHaveBeenLastCalledWith('2026-09-02', '2026-12-10');
    expect(screen.getByRole('header', { name: 'December 2026 so far' })).toBeOnTheScreen();
  });

  test('tapping the chosen period keeps it', async () => {
    await open();

    await pick('November 2026');

    expect(screen.getByRole('radio', { name: 'November 2026' })).toBeSelected();
  });
});

describe('a year', () => {
  test('from December 1, the current year so far, with its busiest month', async () => {
    mockClock.today = '2026-12-01';
    await open();

    await pick('2026 so far');

    expect(await screen.findByText('Your month with the most outfits: November, with 6.')).toBeOnTheScreen();
    expect(list).toHaveBeenLastCalledWith('2025-10-03', '2026-12-01');
    expect(screen.getByLabelText('You logged 11 outfits on 11 days.')).toBeOnTheScreen();
    expect(screen.getByText('You wore 75% of the pieces you had in 2026: 3 of 4.')).toBeOnTheScreen();
    expect(screen.getByText('Best cost per wear to date, among what you wore in 2026: Jeans · Blue, $2.00.')).toBeOnTheScreen();
  });

  test('the rest of the time, the previous year', async () => {
    mockClock.today = '2027-01-01';
    await open();

    expect(screen.getByRole('radio', { name: 'December 2026' })).toBeSelected();
    expect(screen.getByRole('radio', { name: 'January 2027 so far' })).toBeOnTheScreen();
    await pick('2026');

    expect(await screen.findByRole('header', { name: '2026' })).toBeOnTheScreen();
    expect(list).toHaveBeenLastCalledWith('2025-10-03', '2026-12-31');
  });
});

describe('too few days', () => {
  test('says how many are missing, with no figures', async () => {
    answer(days('2026-11-02', 4).map((day) => wear(day, 'jeans')));
    await open();

    expect(screen.getByText('November 2026: 4 of the 5 days with a logged outfit that a recap needs.')).toBeOnTheScreen();
    expect(screen.queryByLabelText(/^You logged/)).toBeNull();
    expect(screen.queryByText('Each day you log an outfit counts.')).toBeNull();
    expect(shareButton()).toBeNull();
  });

  test('a period still running says it can fill up', async () => {
    await open();

    await pick('December 2026 so far');

    expect(await screen.findByText('December 2026 so far: 0 of the 5 days with a logged outfit that a recap needs.')).toBeOnTheScreen();
    expect(screen.getByText('Each day you log an outfit counts.')).toBeOnTheScreen();
  });
});

test("Stats' year on the phone is untouched, though it ends before the days the recap reads", async () => {
  storeWears('user-1', '2025-07-10', '2026-07-10', [wear('2026-07-01', 'jeans')]);
  const before = kvGet(storedWearsKey('user-1'));
  await open();
  await pick('December 2026 so far');
  await screen.findByText(/of the 5 days/);

  expect(list).toHaveBeenCalledTimes(2);
  expect(kvGet(storedWearsKey('user-1'))).toBe(before);
});

describe("Today's card", () => {
  test("seeing last month's recap answers it", async () => {
    await open();

    expect(kvGet(recapCardKey('user-1'))).toBe('2026-11');
  });

  test.each([
    ['ends before the month does', '2026-11-20', null],
    ['has the whole month', '2026-12-08', '2026-11'],
  ])('offline, a copy that %s (%s) leaves the answer as %s', async (_case, to, stored) => {
    list.mockRejectedValue(new Error('offline'));
    storeWears('user-1', addDays(to, -365), to, HISTORY);
    await open();

    expect(screen.getByLabelText('You logged 6 outfits on 6 days.')).toBeOnTheScreen();
    expect(kvGet(recapCardKey('user-1'))).toBe(stored);
  });

  test('a month without enough days, or one that did not load, leaves it as it was', async () => {
    answer([]);
    const { unmount } = await render(<RecapScreen />);
    await screen.findByText(/of the 5 days/);
    await unmount();
    list.mockRejectedValue(new Error('offline'));
    await open();

    expect(kvGet(recapCardKey('user-1'))).toBeNull();
  });
});

describe('sharing', () => {
  const thumbUrls = new Map([
    ['jeans', 'https://signed/jeans'],
    ['blouse', 'https://signed/blouse'],
    ['skirt', 'https://signed/skirt'],
  ]);
  // expo-image's native wrapper changes the event it gets, so each one is new.
  const loaded = () => ({ nativeEvent: { source: { url: '', width: 1, height: 1, mediaType: null } } });
  const send = () => screen.getByRole('button', { name: 'Share image' });
  async function openSheet(): Promise<void> {
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Share' }));
  }

  test('shows the image, waits for its thumbnails and shares it once, announcing that it was created', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    setCloset({ thumbUrls });
    await openSheet();
    const image = within(screen.getByTestId('recap-card'));
    expect(image.getByText('November 2026')).toBeOnTheScreen();
    expect(image.queryByText(/cost per wear/)).toBeNull();
    expect(send()).toBeDisabled();

    await fireEvent(image.getByTestId('recap-image-jeans'), 'load', loaded());
    expect(send()).toBeDisabled();
    await fireEvent(image.getByTestId('recap-image-blouse'), 'load', loaded());
    await fireEvent.press(send());

    expect(captureRef).toHaveBeenCalledTimes(1);
    expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///cache/outfit.png', expect.objectContaining({ dialogTitle: 'Share your recap' }));
    expect(screen.queryByTestId('recap-card')).toBeNull();
    expect(screen.getByText('Your recap image was created.')).toBeOnTheScreen();
    expect(announce).toHaveBeenCalledWith('Your recap image was created.');
  });

  test.each([
    ['a failed capture', () => jest.mocked(captureRef).mockRejectedValueOnce(new Error('not laid out')), "Couldn't create the image. Try again."],
    ['a phone that cannot share', () => jest.mocked(Sharing.isAvailableAsync).mockResolvedValue(false), "Sharing isn't available on this device."],
  ])('%s stays in the sheet and is announced', async (_case, arrange, message) => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    arrange();
    await openSheet();

    await fireEvent.press(send());

    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(screen.getByTestId('recap-card')).toBeOnTheScreen();
    expect(announce).toHaveBeenCalledWith(message);
    expect(screen.queryByText('Your recap image was created.')).toBeNull();
  });

  test('another period drops the last message', async () => {
    await openSheet();
    await fireEvent.press(send());
    expect(await screen.findByText('Your recap image was created.')).toBeOnTheScreen();

    await pick('2026 so far');

    expect(screen.queryByText('Your recap image was created.')).toBeNull();
  });
});

test('waits for the closet: a piece donated on another phone before the month is not counted', async () => {
  let finish = (): void => undefined;
  mockCloset.refresh.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => {
          setCloset({ garments: [JEANS, BLOUSE, COAT, { ...SKIRT, status: 'donated', updated_at: at('2026-10-15') }] });
          resolve();
        };
      }),
  );
  await open();
  expect(screen.getByTestId('recap-loading')).toBeOnTheScreen();
  expect(screen.queryByText(/of the pieces you had/)).toBeNull();

  await act(async () => {
    finish();
    await Promise.resolve();
  });

  expect(screen.getByText('You wore 100% of the pieces you had in November: 3 of 3.')).toBeOnTheScreen();
  expect(screen.queryByTestId('recap-loading')).toBeNull();
});

test('a piece donated a moment ago still counts for last month when the closet could not be refreshed', async () => {
  setCloset({ garments: [JEANS, BLOUSE, COAT, { ...SKIRT, status: 'donated', updated_at: at('2026-12-10') }], status: 'offline' });
  await open();

  expect(screen.getByText('You wore 75% of the pieces you had in November: 3 of 4.')).toBeOnTheScreen();
  expect(shareButton()).toBeOnTheScreen();
});

describe('offline', () => {
  beforeEach(() => {
    list.mockRejectedValue(new Error('offline'));
    setCloset({ status: 'offline' });
  });

  test('the stored history serves the recap, with the queued outfits, and says it may be incomplete', async () => {
    storeWears('user-1', '2025-12-08', '2026-12-08', HISTORY);
    enqueueWear('user-1', { wearId: 'q1', garmentIds: ['jeans'], wornOn: '2026-11-28', occasion: null, score: null });
    await open();

    expect(screen.getByLabelText('You logged 7 outfits on 7 days.')).toBeOnTheScreen();
    expect(
      screen.getByText('Offline: this uses the history saved on this phone up to December 8, so some outfits may be missing.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/^Connect to share/)).toBeNull();
    expect(shareButton()).toBeOnTheScreen();
  });

  test('a year Stats has stored works too, though the 90 days before it are not there', async () => {
    storeWears('user-1', '2025-12-08', '2026-12-08', HISTORY);
    await open();

    await pick('2026 so far');

    expect(await screen.findByLabelText('You logged 11 outfits on 11 days.')).toBeOnTheScreen();
  });

  const LOAD_ERROR = "Couldn't load your outfit history. Check your internet and try again.";
  const NO_SHARE = 'Connect to share it with every outfit counted.';

  test('a phone last online on November 20 shares nothing in December, and calls no month empty', async () => {
    storeWears('user-1', '2025-11-20', '2026-11-20', HISTORY);
    await open();

    expect(screen.getByLabelText('You logged 6 outfits on 6 days.')).toBeOnTheScreen();
    expect(screen.getByText(NO_SHARE)).toBeOnTheScreen();
    expect(shareButton()).toBeNull();

    await pick('2026 so far');
    expect(await screen.findByLabelText('You logged 11 outfits on 11 days.')).toBeOnTheScreen();
    expect(screen.getByText(NO_SHARE)).toBeOnTheScreen();
    expect(shareButton()).toBeNull();

    await pick('December 2026 so far');
    expect(await screen.findByText(LOAD_ERROR)).toBeOnTheScreen();
    expect(screen.queryByText(/of the 5 days/)).toBeNull();
    expect(shareButton()).toBeNull();
  });

  test.each([
    ['the morning of its last day', '2026-11-30', false],
    ['the day after', '2026-12-01', true],
  ])('a finished month, from a copy of %s (%s), can be shared: %s', async (_case, to, shareable) => {
    storeWears('user-1', addDays(to, -365), to, HISTORY);
    await open();

    expect(screen.getByLabelText('You logged 6 outfits on 6 days.')).toBeOnTheScreen();
    expect(shareButton() !== null).toBe(shareable);
    expect(screen.queryByText(NO_SHARE) !== null).toBe(!shareable);
  });

  test.each([
    ['yesterday', '2026-12-09', true],
    ['two days ago', '2026-12-08', false],
  ])('a month still running, from a copy of %s (%s), can be shared: %s', async (_case, to, shareable) => {
    storeWears('user-1', addDays(to, -365), to, [...days('2026-12-01', 6).map((day) => wear(day, 'jeans')), ...HISTORY]);
    await open();

    await pick('December 2026 so far');

    expect(await screen.findByLabelText('You logged 6 outfits on 6 days.')).toBeOnTheScreen();
    expect(shareButton() !== null).toBe(shareable);
    expect(screen.queryByText(NO_SHARE) !== null).toBe(!shareable);
  });

  test.each([
    ['a finished month', 'November 2026', '2026-11-20', '2026-11-02'],
    ['a month still running', 'December 2026 so far', '2026-12-08', '2026-12-01'],
  ])('%s with few days in an old copy may have more: no count, and Try again', async (_case, chip, to, first) => {
    storeWears('user-1', addDays(to, -365), to, days(first, 4).map((day) => wear(day, 'jeans')));
    await open();
    await pick(chip);

    expect(await screen.findByText(LOAD_ERROR)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
    expect(screen.queryByText(/of the 5 days/)).toBeNull();
    expect(screen.queryByText(/^Offline:/)).toBeNull();
  });

  test('few days in a recent copy are counted, with the offline note', async () => {
    storeWears('user-1', '2025-12-09', '2026-12-09', [wear('2026-12-02', 'jeans'), ...HISTORY]);
    await open();

    await pick('December 2026 so far');

    expect(await screen.findByText('December 2026 so far: 1 of the 5 days with a logged outfit that a recap needs.')).toBeOnTheScreen();
    expect(screen.getByText(/^Offline: .* up to December 9/)).toBeOnTheScreen();
  });

  test('a copy older than the month is not a month without outfits: it offers Try again', async () => {
    storeWears('user-1', '2025-10-20', '2026-10-20', HISTORY);
    await open();

    expect(screen.getByText("Couldn't load your outfit history. Check your internet and try again.")).toBeOnTheScreen();
    expect(screen.queryByText(/of the 5 days/)).toBeNull();

    answer(HISTORY);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByLabelText('You logged 6 outfits on 6 days.')).toBeOnTheScreen();
    expect(mockCloset.refresh).toHaveBeenCalledTimes(2);
  });
});

test('a closet that could not be refreshed says its figures may be old', async () => {
  setCloset({ status: 'offline' });
  await open();

  expect(screen.getByLabelText('You logged 6 outfits on 6 days.')).toBeOnTheScreen();
  expect(screen.getByText("Your closet couldn't be updated, so some figures may be out of date.")).toBeOnTheScreen();
});

test('at the largest text sizes the figures stack and no label is cut', async () => {
  mockWindow.fontScale = 2;
  await open();

  const row = screen.getByLabelText('You wore this 6 times: Jeans · Blue.');
  for (const text of within(row).getAllByText(/./)) expect(text.props.numberOfLines).toBeUndefined();
  const tiles = screen.getAllByLabelText(/^6 (outfits logged|days with an outfit)$/, { includeHiddenElements: true });
  expect(tiles).toHaveLength(2);
  for (const tile of tiles) expect(tile).toHaveStyle({ flexBasis: '100%' });
});

test('in Spanish', async () => {
  kvSet('locale-preference', 'es');
  mockClock.today = '2026-12-10';
  await open((node) => <I18nProvider>{node}</I18nProvider>);

  expect(screen.getByRole('header', { name: 'Noviembre 2026' })).toBeOnTheScreen();
  expect(screen.getByLabelText('Registraste 6 outfits en 6 días.')).toBeOnTheScreen();
  expect(screen.getByLabelText('Usaste esta prenda 6 veces: Jeans · Azul.')).toBeOnTheScreen();
  expect(screen.getByText('Usaste el 75% de las prendas que tenías en noviembre: 3 de 4.')).toBeOnTheScreen();
  expect(screen.getByText('De vuelta tras 90 días o más sin uso: Abrigo · Verde.')).toBeOnTheScreen();

  await pick('2026 hasta ahora');

  expect(await screen.findByText('Tu mes con más outfits: noviembre, con 6.')).toBeOnTheScreen();
  expect(screen.getByText('Usaste el 75% de las prendas que tenías en 2026: 3 de 4.')).toBeOnTheScreen();
  expect(screen.getByText(/^Mejor costo por uso hasta hoy, entre lo que usaste en 2026: Jeans · Azul, /)).toBeOnTheScreen();

  await pick('Diciembre 2026 hasta ahora');

  expect(await screen.findByText('Cada día con un outfit registrado cuenta.')).toBeOnTheScreen();
});

test('Back returns where it was opened from', async () => {
  await open();

  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

  expect(router.back).toHaveBeenCalledTimes(1);
});
