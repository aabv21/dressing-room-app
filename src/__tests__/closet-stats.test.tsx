// The Closet tab's segments (mockup 04 screens 1–2): Items | Stats | Diary, the Stats segment's
// period chips, KPIs, most-worn bars, colors, balance and the unused list, and donated garments
// hidden from the active closet. The closet is a small external store so `replaceLocal` re-renders
// the screen as the real provider does.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo, Alert } from 'react-native';

import BuildScreen from '../app/(tabs)/build';
import ClosetScreen from '../app/(tabs)/closet';
import type { Challenge } from '../challenges/challengeKinds';
import { completeChallenge, fetchLatestChallenge } from '../challenges/challengeRepository';
import { challengeKey } from '../challenges/challengeStore';
import { deleteGarment, updateGarment, type Garment } from '../closet/garmentRepository';
import { I18nProvider } from '../i18n/I18nProvider';
import { kvRemove, kvSet } from '../lib/kv';
import { enqueueWear, wearQueueKey } from '../outfits/wearQueue';
import { localDate } from '../lib/localDate';
import { readStoredWears, storedWearsKey, storeWears } from '../stats/storedWears';
import { listWears, type WearWithItems } from '../stats/wearsRepository';
import { garment } from '../test/garmentFixture';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/publicAppConfigMock.ts
jest.mock('../lib/publicAppConfig', () => require('../test/publicAppConfigMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`), not a module-scoped import
jest.mock('@shopify/flash-list', () => require('../test/flashListMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/reanimatedMock.ts's module doc
jest.mock('react-native-reanimated', () => require('../test/reanimatedMock'));
jest.mock('../perf/useFrameStats', () => ({
  useFrameStats: () => ({
    stats: { frames: 0, dropped: 0, droppedRatio: 0, p95Ms: 0, medianMs: 0 },
    reset: () => undefined,
  }),
}));
jest.mock('expo-router', () => ({
  useNavigation: () => ({ setParams: jest.fn(), isFocused: () => true }),
  router: { push: jest.fn(), setParams: jest.fn() },
  useIsFocused: jest.fn(() => true),
  useLocalSearchParams: () => ({}),
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('../lib/localDate', () => ({ localDate: jest.fn(() => '2026-11-08') }));
jest.mock('../stats/wearsRepository', () => ({ listWears: jest.fn() }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/savedClientsMock.ts
jest.mock('../outfits/savedOutfits', () => require('../test/savedClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/outfitClientsMock.ts
jest.mock('../outfits/outfitRepository', () => require('../test/outfitClientsMock'));
// The Diary segment reads the signed-in user (its deletes clear Today's worn record).
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/householdProviderMock.tsx
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../closet/garmentRepository', () => ({ updateGarment: jest.fn(), deleteGarment: jest.fn() }));
jest.mock('../challenges/challengeRepository', () => ({ fetchLatestChallenge: jest.fn(), completeChallenge: jest.fn() }));

const mockStore: { garments: Garment[]; listeners: Set<() => void> } = { garments: [], listeners: new Set() };
function mockSetGarments(next: Garment[]): void {
  mockStore.garments = next;
  for (const listener of mockStore.listeners) listener();
}
jest.mock('../closet/ClosetProvider', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock()'s factory can only reference globals (incl. `require`)
  const { useSyncExternalStore } = require('react') as typeof import('react');
  const subscribe = (listener: () => void) => {
    mockStore.listeners.add(listener);
    return () => {
      mockStore.listeners.delete(listener);
    };
  };
  return {
    useCloset: () => {
      const garments = useSyncExternalStore(subscribe, () => mockStore.garments);
      return {
        garments,
        thumbUrls: new Map<string, string>(),
        status: 'ready',
        refresh: () => Promise.resolve(),
        replaceLocal: (g: Garment) => {
          mockSetGarments(mockStore.garments.map((entry) => (entry.id === g.id ? g : entry)));
        },
        removeLocal: (id: string) => {
          mockSetGarments(mockStore.garments.filter((entry) => entry.id !== id));
        },
      };
    },
    usePendingPolling: jest.fn(),
  };
});
jest.mock('../closet/UploadQueueProvider', () => ({
  useUploadQueue: () => ({
    pending: 0,
    failed: 0,
    enqueue: jest.fn(),
    enqueueReplacement: jest.fn(),
    retryFailed: jest.fn(),
    discardFailed: jest.fn(),
  }),
}));

const JEANS = '00000000-0000-4000-8000-000000000001';
const SNEAKERS = '00000000-0000-4000-8000-000000000002';
const BLOUSE = '00000000-0000-4000-8000-000000000003';
const SKIRT = '00000000-0000-4000-8000-000000000004';
const OLD_COAT = '00000000-0000-4000-8000-000000000005';
const DONATED_TEE = '00000000-0000-4000-8000-000000000006';

const done = { extraction_status: 'done', reviewed_at: '2026-11-01T12:00:00.000Z' } as const;
const CLOSET: Garment[] = [
  garment({ ...done, id: JEANS, category: 'jeans', colors: ['blue'], wear_count: 21 }),
  garment({ ...done, id: SNEAKERS, category: 'sneakers', colors: ['white'], wear_count: 14 }),
  garment({ ...done, id: BLOUSE, category: 'blouse', colors: ['white'], wear_count: 7 }),
  garment({ ...done, id: SKIRT, category: 'skirt', colors: ['camel'], wear_count: 1 }),
  garment({ ...done, id: OLD_COAT, category: 'coat', colors: ['green'], created_at: '2026-01-10T12:00:00.000Z' }),
  garment({
    ...done,
    id: DONATED_TEE,
    category: 't_shirt',
    colors: ['black'],
    status: 'donated',
    wear_count: 1,
    created_at: '2026-01-10T12:00:00.000Z',
  }),
];

/**
 * 21 wears from Nov 1 to Nov 7 (3 a day): jeans in all of them, sneakers in the first 14 and the
 * blouse in the last 7; every third wear scores 91, the rest 70 (mean 77). One October wear with
 * the skirt and the since-donated tee sits outside the month.
 */
function history(): WearWithItems[] {
  const wears: WearWithItems[] = [];
  for (let i = 0; i < 21; i += 1) {
    const day = `2026-11-0${String(1 + Math.floor(i / 3))}`;
    wears.push({
      id: `w-${String(i)}`,
      wornOn: day,
      occasion: null,
      score: i % 3 === 0 ? 91 : 70,
      garmentIds: [JEANS, i < 14 ? SNEAKERS : BLOUSE],
    });
  }
  wears.push({ id: 'w-oct', wornOn: '2026-10-15', occasion: null, score: null, garmentIds: [SKIRT, DONATED_TEE] });
  return wears.reverse();
}

// The device's text size (iOS Dynamic Type, Android font scale).
const mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

const mockedListWears = jest.mocked(listWears);
const mockedUpdate = jest.mocked(updateGarment);
const mockedDelete = jest.mocked(deleteGarment);
const mockedPush = jest.mocked(router.push);
const mockedLocalDate = jest.mocked(localDate);
const mockedFetchChallenge = jest.mocked(fetchLatestChallenge);
const mockedComplete = jest.mocked(completeChallenge);

/** Outfits logged on 4 of its days by the fixture's history (Nov 4–7); today, Nov 8, leaves 2 days. */
const CHALLENGE: Challenge = {
  id: 'c-1',
  kind: 'log_days',
  target: 5,
  startsOn: '2026-11-04',
  endsOn: '2026-11-09',
  pausedAt: null,
  completedAt: null,
  endedAt: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockWindow.fontScale = 1;
  mockSetGarments(CLOSET);
  mockedListWears.mockResolvedValue(history());
  mockedUpdate.mockResolvedValue({ ok: true });
  mockedDelete.mockResolvedValue({ ok: true });
  mockedLocalDate.mockReturnValue('2026-11-08');
  kvRemove(storedWearsKey('user-1'));
  kvRemove(wearQueueKey('user-1'));
  kvRemove(challengeKey('user-1'));
  mockedFetchChallenge.mockResolvedValue(null);
  mockedComplete.mockResolvedValue({ ok: true, challenge: { ...CHALLENGE, completedAt: '2026-11-08T12:00:00.000Z' } });
});

const tab = (name: string) => screen.getByRole('tab', { name });

/** Opens Stats and waits for the history, for closets whose KPIs aren't the fixture's 60%. */
async function openStatsLoaded(): Promise<void> {
  await render(<ClosetScreen />);
  await fireEvent.press(tab('Stats'));
  await screen.findByText('outfits logged');
}

async function openStats(): Promise<void> {
  await render(<ClosetScreen />);
  await fireEvent.press(tab('Stats'));
  await screen.findByText('60%');
}

describe('segments', () => {
  test('the tabs switch between Items, Stats and Diary', async () => {
    await render(<ClosetScreen />);
    expect(tab('Items')).toBeSelected();
    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(5);

    await fireEvent.press(tab('Stats'));
    expect(tab('Stats')).toBeSelected();
    expect(tab('Items')).not.toBeSelected();
    expect(await screen.findByText('What you wear most')).toBeOnTheScreen();
    expect(screen.queryByTestId(/^grid-cell-/)).not.toBeOnTheScreen();

    await fireEvent.press(tab('Diary'));
    expect(tab('Diary')).toBeSelected();
    expect(screen.queryByText('What you wear most')).not.toBeOnTheScreen();

    await fireEvent.press(tab('Items'));
    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(5);
  });
});

describe('stats', () => {
  test('fetches a year of wears and renders the KPIs for the month', async () => {
    await openStats();

    expect(mockedListWears).toHaveBeenCalledWith('2025-11-08', '2026-11-08');
    expect(screen.getByRole('radio', { name: 'Month' })).toBeSelected();
    expect(screen.getByText('of your closet worn this month')).toBeOnTheScreen();
    expect(screen.getByText('21')).toBeOnTheScreen();
    expect(screen.getByText('outfits logged')).toBeOnTheScreen();
    expect(screen.getByText('77%')).toBeOnTheScreen();
    expect(screen.getByText('average outfit score')).toBeOnTheScreen();
    expect(screen.queryByText('in a row')).not.toBeOnTheScreen();
  });

  test('with no challenge, the fourth tile offers one and opens the challenge screen', async () => {
    await openStats();

    const tile = await screen.findByRole('link', { name: 'Try a challenge' });
    expect(screen.getByText('try a challenge')).toBeOnTheScreen();
    await fireEvent.press(tile);
    expect(mockedPush).toHaveBeenCalledWith('/challenge');
  });

  test("a running challenge shows its progress from the same year of wears, and the days left", async () => {
    mockedFetchChallenge.mockResolvedValue(CHALLENGE);
    await openStats();

    expect(await screen.findByText('4/5')).toBeOnTheScreen();
    expect(screen.getByText('challenge · 2 days left')).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: '4 of 5, challenge · 2 days left' })).toBeOnTheScreen();
    expect(mockedComplete).not.toHaveBeenCalled();
  });

  test('reaching the target records the completion once and reads as done', async () => {
    mockedFetchChallenge.mockResolvedValue({ ...CHALLENGE, target: 4 });
    mockedComplete.mockResolvedValue({ ok: true, challenge: { ...CHALLENGE, target: 4, completedAt: '2026-11-08T12:00:00.000Z' } });
    await openStats();

    expect(await screen.findByText('challenge done')).toBeOnTheScreen();
    expect(screen.getByText('4/4')).toBeOnTheScreen();
    expect(mockedComplete).toHaveBeenCalledTimes(1);
    expect(mockedComplete).toHaveBeenCalledWith('c-1');
  });

  test("the tile's label is a polite live region, so TalkBack hears the completion", async () => {
    mockedFetchChallenge.mockResolvedValue(CHALLENGE);
    await openStats();

    expect(await screen.findByText('challenge · 2 days left')).toHaveProp('accessibilityLiveRegion', 'polite');
  });

  test('a paused challenge says so', async () => {
    mockedFetchChallenge.mockResolvedValue({ ...CHALLENGE, pausedAt: '2026-11-06T12:00:00.000Z' });
    await openStats();

    expect(await screen.findByText('challenge paused')).toBeOnTheScreen();
    expect(screen.getByText('4/5')).toBeOnTheScreen();
  });

  test('the challenge tile survives a failed read: the other tiles render and it offers a challenge', async () => {
    mockedFetchChallenge.mockRejectedValue(new Error('relation "challenges" does not exist'));
    await openStats();

    expect(screen.getByText('77%')).toBeOnTheScreen();
    expect(await screen.findByRole('link', { name: 'Try a challenge' })).toBeOnTheScreen();
  });

  test('opens the recap, also while the history is loading', async () => {
    mockedListWears.mockReturnValue(new Promise(() => undefined));
    await render(<ClosetScreen />);
    await fireEvent.press(tab('Stats'));

    await fireEvent.press(screen.getByRole('link', { name: 'Your monthly and yearly recap' }));

    expect(mockedPush).toHaveBeenCalledWith('/recap');
  });

  test('switching the period rescopes the KPIs from the same year of history', async () => {
    await openStats();

    await fireEvent.press(screen.getByRole('radio', { name: '6 months' }));

    // The October wear adds the skirt (the donated tee doesn't count): 4 of 5 active garments.
    expect(await screen.findByText('80%')).toBeOnTheScreen();
    expect(mockedListWears).toHaveBeenCalledTimes(1);
    expect(screen.getByText('of your closet worn these 6 months')).toBeOnTheScreen();
    expect(screen.getByText('22')).toBeOnTheScreen();
  });

  test('most worn: the first tap shows the detail, the second opens the garment', async () => {
    await openStats();
    expect(screen.getByRole('button', { name: 'Sneakers · White, 14 wears' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Blouse · White, 7 wears' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Jeans · Blue, 21 wears' }));
    expect(screen.getByText('21 wears · last: yesterday')).toBeOnTheScreen();
    expect(mockedPush).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Jeans · Blue, 21 wears' }));
    expect(mockedPush).toHaveBeenCalledWith(`/garment/${JEANS}`);
  });

  test('a color tap opens Items filtered to that color, and the chip clears it', async () => {
    await openStats();
    expect(screen.queryByText(/^Black /)).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('proportion-legend-white'));

    expect(tab('Items')).toBeSelected();
    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(2);
    expect(screen.getByTestId(`grid-cell-${SNEAKERS}`)).toBeOnTheScreen();
    expect(screen.getByTestId(`grid-cell-${BLOUSE}`)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Clear the White filter' }));
    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Clear the White filter' })).not.toBeOnTheScreen();
  });

  test('"Other" filters Items to the colors not shown', async () => {
    const PINK = '00000000-0000-4000-8000-0000000000a1';
    const RED = '00000000-0000-4000-8000-0000000000a2';
    const BLACK = '00000000-0000-4000-8000-0000000000a3';
    // Seven colors: white leads, the rest tie and sort by name, so pink and red fall into "Other".
    mockSetGarments([
      ...CLOSET,
      garment({ ...done, id: PINK, category: 't_shirt', colors: ['pink'] }),
      garment({ ...done, id: RED, category: 'sweater', colors: ['red'] }),
      garment({ ...done, id: BLACK, category: 'heels', colors: ['black'] }),
    ]);
    await openStatsLoaded();

    await fireEvent.press(screen.getByTestId('proportion-legend-other'));

    expect(tab('Items')).toBeSelected();
    expect(screen.getAllByTestId(/^grid-cell-/).map((cell) => cell.props.testID as string).sort()).toEqual(
      [`grid-cell-${PINK}`, `grid-cell-${RED}`].sort(),
    );
    expect(screen.getByRole('button', { name: 'Clear the Other filter' })).toBeOnTheScreen();
  });

  test("a card's title and its aside wrap onto two lines at a large text size, never squeezing the title out", async () => {
    await openStats();
    const header = screen.getByRole('header', { name: 'Your colors' }).parent;
    expect(header).toHaveStyle({ flexWrap: 'wrap' });
  });

  test('at the default text size the three buttons sit under the label, which keeps the row\'s width', async () => {
    await openStats();
    const row = screen.getByTestId(`unused-row-${OLD_COAT}`);
    expect(row).toHaveStyle({ flexDirection: 'column' });
    expect(within(row).getByText('Coat · Green')).toHaveStyle({ flex: 1 });
    expect(within(row).getByText('Coat · Green')).toHaveProp('numberOfLines', 1);
    const minis = screen.getByTestId(`unused-minis-${OLD_COAT}`);
    expect(minis).toHaveStyle({ flexDirection: 'row', flexWrap: 'wrap' });
    expect(within(minis).getAllByRole('button')).toHaveLength(3);
    expect(within(minis).queryByText('Coat · Green')).toBeNull();
    expect(screen.getByTestId(`donated-minis-${DONATED_TEE}`)).toHaveStyle({ flexWrap: 'wrap' });
  });

  test('at the largest text sizes an unused row puts its label on its own line, with the buttons wrapping under it', async () => {
    mockWindow.fontScale = 3.1;
    await openStats();
    const row = screen.getByTestId(`unused-row-${OLD_COAT}`);
    expect(row).toHaveStyle({ flexDirection: 'column' });
    expect(within(row).getByText('Coat · Green').props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId(`unused-minis-${OLD_COAT}`)).toHaveStyle({ flexWrap: 'wrap' });
    expect(within(row).getByRole('button', { name: 'Suggest tomorrow, Coat · Green' })).toBeOnTheScreen();
    expect(within(row).getByRole('button', { name: 'Donate, Coat · Green' })).toBeOnTheScreen();
  });

  test('balance shows the slot counts, and the insight opens For you', async () => {
    await openStats();

    expect(screen.getByText('Closet balance')).toBeOnTheScreen();
    expect(screen.getByLabelText('Top, 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Bottom, 2')).toBeOnTheScreen();
    expect(screen.getByLabelText('Shoes, 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Outerwear, 1')).toBeOnTheScreen();

    const insight = screen.getByRole('link', {
      name: 'Tip: One more top that matches would take you from 2 to 4 possible outfits. → For you',
    });
    await fireEvent.press(insight);
    expect(mockedPush).toHaveBeenCalledWith('/for-you');
  });

  test('"Wear it" pins the garment for tomorrow', async () => {
    await openStats();
    expect(screen.getByText('Unused for 6 months')).toBeOnTheScreen();
    expect(screen.getByText('Coat · Green')).toBeOnTheScreen();
    // The donated tee is listed under Donated, never as unused.
    expect(screen.queryByTestId(`unused-row-${DONATED_TEE}`)).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Suggest tomorrow, Coat · Green' }));

    expect(mockedUpdate).toHaveBeenCalledWith(OLD_COAT, { pinned_on: '2026-11-09' });
    expect(await screen.findByText('Pinned for tomorrow ✓')).toBeOnTheScreen();
  });

  test('a pinned row keeps Donate', async () => {
    await openStats();

    await fireEvent.press(screen.getByRole('button', { name: 'Suggest tomorrow, Coat · Green' }));

    expect(await screen.findByText('Pinned for tomorrow ✓')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Donate, Coat · Green' })).toBeOnTheScreen();
  });

  test('a lent or uncategorized row offers no "Suggest tomorrow", only Donate', async () => {
    const old = { ...done, created_at: '2026-01-10T12:00:00.000Z' } as const;
    mockSetGarments([
      garment({ ...old, id: OLD_COAT, category: 'coat', colors: ['green'], status: 'lent' }),
      garment({ ...old, id: 'unnamed-1', colors: ['red'] }),
    ]);
    await openStatsLoaded();

    expect(screen.getByText('Lent out')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Suggest tomorrow/ })).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Donate, Coat · Green' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Donate, .* · Red$/ })).toBeOnTheScreen();
  });

  test('"Wear it" pins for the day after the tap, even past midnight', async () => {
    await openStats();
    mockedLocalDate.mockReturnValue('2026-11-09');

    await fireEvent.press(screen.getByRole('button', { name: 'Suggest tomorrow, Coat · Green' }));

    expect(mockedUpdate).toHaveBeenCalledWith(OLD_COAT, { pinned_on: '2026-11-10' });
    expect(await screen.findByText('Pinned for tomorrow ✓')).toBeOnTheScreen();
  });

  test('a pin commits onto the newest copy of the garment', async () => {
    let finish: (value: { ok: true }) => void = () => undefined;
    mockedUpdate.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await openStats();

    await fireEvent.press(screen.getByRole('button', { name: 'Suggest tomorrow, Coat · Green' }));
    // A refresh lands while the pin is in flight.
    await act(async () => {
      mockSetGarments(mockStore.garments.map((g) => (g.id === OLD_COAT ? { ...g, wear_count: 3 } : g)));
      await Promise.resolve();
    });
    await act(async () => {
      finish({ ok: true });
      await Promise.resolve();
    });

    expect(mockStore.garments.find((g) => g.id === OLD_COAT)).toMatchObject({
      wear_count: 3,
      pinned_on: '2026-11-09',
    });
  });

  test('"Donate" confirms, sets donated and the row disappears', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openStats();

    await fireEvent.press(screen.getByRole('button', { name: 'Donate, Coat · Green' }));
    expect(alert).toHaveBeenCalledTimes(1);
    expect(mockedUpdate).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    expect(buttons.map((button) => button.text)).toEqual(['Cancel', 'Donate']);

    const before = Date.now();
    await act(async () => {
      buttons.find((button) => button.text === 'Donate')?.onPress?.();
      await Promise.resolve();
    });

    expect(mockedUpdate).toHaveBeenCalledWith(OLD_COAT, { status: 'donated' });
    // The recap reads the day a piece left from its row, which here is still the local one.
    const row = mockStore.garments.find((g) => g.id === OLD_COAT);
    expect(row?.status).toBe('donated');
    expect(Date.parse(row?.updated_at ?? '')).toBeGreaterThanOrEqual(before);
    await waitFor(() => {
      expect(screen.queryByTestId(`unused-row-${OLD_COAT}`)).not.toBeOnTheScreen();
    });
    expect(screen.queryByText('Unused for 6 months')).not.toBeOnTheScreen();
  });

  test('a failed Donate shows the error and keeps the row', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockedUpdate.mockResolvedValue({ ok: false, error: 'network' });
    await openStats();

    await fireEvent.press(screen.getByRole('button', { name: 'Donate, Coat · Green' }));
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    await act(async () => {
      buttons.find((button) => button.text === 'Donate')?.onPress?.();
      await Promise.resolve();
    });

    expect(await screen.findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
    expect(screen.getByText('Coat · Green')).toBeOnTheScreen();
    alert.mockRestore();
  });

  test('a failed pin shows the error and keeps the buttons', async () => {
    mockedUpdate.mockResolvedValue({ ok: false, error: 'network' });
    await openStats();

    await fireEvent.press(screen.getByRole('button', { name: 'Suggest tomorrow, Coat · Green' }));

    expect(await screen.findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Suggest tomorrow, Coat · Green' })).toBeOnTheScreen();
    expect(screen.queryByText('Pinned for tomorrow ✓')).not.toBeOnTheScreen();
  });

  test('an empty closet and history render zeros without crashing', async () => {
    mockSetGarments([]);
    mockedListWears.mockResolvedValue([]);
    await render(<ClosetScreen />);
    await fireEvent.press(tab('Stats'));

    expect(await screen.findByText('0%')).toBeOnTheScreen();
    // The outfits KPI plus the four balance rows.
    expect(screen.getAllByText('0')).toHaveLength(5);
    expect(screen.getByLabelText('Top, 0')).toBeOnTheScreen();
    // The average score and the challenge tile.
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.getByText('Nothing logged in this period yet.')).toBeOnTheScreen();
    expect(screen.queryByText('Your colors')).not.toBeOnTheScreen();
    expect(screen.queryByText('Unused for 6 months')).not.toBeOnTheScreen();
    expect(screen.queryByText(/^Tip:/)).not.toBeOnTheScreen();
  });

  test('one outfit in the period reads in the singular', async () => {
    mockedListWears.mockResolvedValue([
      { id: 'w-one', wornOn: '2026-11-03', occasion: null, score: null, garmentIds: [SKIRT] },
    ]);
    await render(<ClosetScreen />);
    await fireEvent.press(tab('Stats'));

    expect(await screen.findByText('outfit logged')).toBeOnTheScreen();
    expect(screen.getByLabelText('1 outfit logged')).toBeOnTheScreen();
    expect(screen.queryByText('outfits logged')).not.toBeOnTheScreen();
  });

  test('offline stats show the stored history with its date', async () => {
    storeWears('user-1', '2025-11-07', '2026-11-07', history());
    mockedListWears.mockRejectedValue(new Error('offline'));
    await render(<ClosetScreen />);
    await fireEvent.press(tab('Stats'));

    expect(await screen.findByText('Offline — your history as of November 7.')).toBeOnTheScreen();
    expect(screen.getByText('60%')).toBeOnTheScreen();
    expect(screen.queryByText("Couldn't load your outfit history. Check your internet and try again.")).toBeNull();
  });

  test('a wear queued offline counts in the KPIs before it is sent', async () => {
    enqueueWear('user-1', { wearId: 'queued-1', garmentIds: [JEANS], wornOn: '2026-11-08', occasion: null, score: null });
    await render(<ClosetScreen />);
    await fireEvent.press(tab('Stats'));

    expect(await screen.findByText('22')).toBeOnTheScreen();
  });

  test('a successful fetch stores the year for later', async () => {
    await openStats();

    expect(mockedListWears).toHaveBeenCalledWith('2025-11-08', '2026-11-08');
    expect(readStoredWears('user-1')).toEqual({ from: '2025-11-08', to: '2026-11-08', wears: history() });
  });

  test('a failed history fetch shows an error line with a retry that reads it again', async () => {
    mockedListWears.mockRejectedValueOnce(new Error('offline'));
    await render(<ClosetScreen />);
    await fireEvent.press(tab('Stats'));

    expect(await screen.findByText("Couldn't load your outfit history. Check your internet and try again.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('60%')).toBeOnTheScreen();
    expect(mockedListWears).toHaveBeenCalledTimes(2);
  });
});

describe('donated garments', () => {
  test('are gone from Items, the slot counts and the goal', async () => {
    await render(<ClosetScreen />);

    expect(screen.queryByTestId(`grid-cell-${DONATED_TEE}`)).not.toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'All 5' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Tops 1' })).toBeOnTheScreen();
    expect(screen.queryByText('Your first outfit')).not.toBeOnTheScreen();
  });

  test('are gone from Build', async () => {
    await render(<BuildScreen />);

    expect(screen.getByRole('button', { name: 'Blouse, 7 wears' })).toBeOnTheScreen();
    expect(screen.queryByLabelText(/^T-shirt/)).not.toBeOnTheScreen();
  });
});

describe('undoing a donation, and the Donated list', () => {
  const garmentNamed = (id: string): Garment | undefined => mockStore.garments.find((g) => g.id === id);

  async function donateCoat(): Promise<void> {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await fireEvent.press(screen.getByRole('button', { name: 'Donate, Coat · Green' }));
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    await act(async () => {
      buttons.find((button) => button.text === 'Donate')?.onPress?.();
      await Promise.resolve();
    });
    alert.mockRestore();
    await screen.findByText('Donated: Coat · Green.');
  }

  afterEach(() => {
    jest.useRealTimers();
  });

  test('a let-go goal reached by a donation waits out the undo window, and an Undo inside it records nothing', async () => {
    // The donation's local stamp is "now": Nov 8, inside the challenge.
    jest.useFakeTimers({ now: Date.parse('2026-11-08T12:00:00.000Z') });
    // Started Nov 8; the coat hasn't been worn since it was added in January.
    mockedFetchChallenge.mockResolvedValue({ ...CHALLENGE, kind: 'let_go', target: 1, startsOn: '2026-11-08', endsOn: '2026-11-15' });
    // The tee left in February, long before the challenge.
    mockSetGarments(CLOSET.map((g) => (g.id === DONATED_TEE ? { ...g, left_at: '2026-02-01T12:00:00.000Z' } : g)));
    // A timestamp reads as its own day; only "now" is Nov 8.
    const actual = jest.requireActual<typeof import('../lib/localDate')>('../lib/localDate');
    mockedLocalDate.mockImplementation((now?: Date) => (now === undefined ? '2026-11-08' : actual.localDate(now)));
    await openStats();
    await screen.findByText('0/1');
    await donateCoat();
    expect(screen.getByText('1/1')).toBeOnTheScreen();
    expect(mockedComplete).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('0/1')).toBeOnTheScreen();
    // Longer than the undo window: nothing was recorded.
    await act(async () => {
      jest.advanceTimersByTime(5200);
      await Promise.resolve();
    });
    expect(mockedComplete).not.toHaveBeenCalled();
  });

  test('Undo right after Donate puts the coat back where it was', async () => {
    await openStats();
    await donateCoat();

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));

    expect(mockedUpdate).toHaveBeenLastCalledWith(OLD_COAT, { status: 'available' });
    expect(await screen.findByTestId(`unused-row-${OLD_COAT}`)).toBeOnTheScreen();
    expect(garmentNamed(OLD_COAT)?.status).toBe('available');
    expect(screen.queryByText('Donated: Coat · Green.')).not.toBeOnTheScreen();
  });

  test('a lent coat comes back lent', async () => {
    mockSetGarments(CLOSET.map((g) => (g.id === OLD_COAT ? { ...g, status: 'lent' } : g)));
    await openStats();
    await donateCoat();

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));

    expect(mockedUpdate).toHaveBeenLastCalledWith(OLD_COAT, { status: 'lent' });
    await waitFor(() => {
      expect(garmentNamed(OLD_COAT)?.status).toBe('lent');
    });
  });

  test('Undo goes after 5 seconds', async () => {
    jest.useFakeTimers();
    await openStats();
    await donateCoat();

    await act(async () => {
      jest.advanceTimersByTime(5000);
      await Promise.resolve();
    });

    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeOnTheScreen();
    expect(garmentNamed(OLD_COAT)?.status).toBe('donated');
  });

  test('a failed undo says so, also to a screen reader, and offers Undo again; the retry puts it back lent', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    mockSetGarments(CLOSET.map((g) => (g.id === OLD_COAT ? { ...g, status: 'lent' } : g)));
    await openStats();
    await donateCoat();
    mockedUpdate.mockResolvedValueOnce({ ok: false, error: 'network' });

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));

    expect(await screen.findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
    expect(announce).toHaveBeenCalledWith("Couldn't save. Check your internet and try again.");
    expect(garmentNamed(OLD_COAT)?.status).toBe('donated');

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    expect(mockedUpdate).toHaveBeenLastCalledWith(OLD_COAT, { status: 'lent' });
    await waitFor(() => {
      expect(garmentNamed(OLD_COAT)?.status).toBe('lent');
    });
    announce.mockRestore();
  });

  test('the Donated card lists donated garments, the newest donation too', async () => {
    await openStats();
    const card = (): ReturnType<typeof screen.getByTestId> => screen.getByTestId('donated-card');

    expect(within(card()).getByRole('header', { name: 'Donated' })).toBeOnTheScreen();
    expect(within(card()).getByRole('button', { name: 'Restore, T-shirt · Black' })).toBeOnTheScreen();
    expect(within(card()).getByRole('button', { name: 'Delete for good, T-shirt · Black' })).toBeOnTheScreen();
    await donateCoat();
    expect(within(card()).getByRole('button', { name: 'Restore, Coat · Green' })).toBeOnTheScreen();
  });

  test('Restore puts the garment back in the closet and in suggestions', async () => {
    await openStats();

    await fireEvent.press(screen.getByRole('button', { name: 'Restore, T-shirt · Black' }));

    expect(mockedUpdate).toHaveBeenCalledWith(DONATED_TEE, { status: 'available' });
    await waitFor(() => {
      expect(screen.queryByTestId('donated-card')).not.toBeOnTheScreen();
    });
    // What Today's list keeps: available and in suggestions.
    expect(garmentNamed(DONATED_TEE)).toMatchObject({ status: 'available', suggest: true });
  });

  test('a failed restore says so, also to a screen reader, and keeps the row', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    mockedUpdate.mockResolvedValueOnce({ ok: false, error: 'network' });
    await openStats();

    await fireEvent.press(screen.getByRole('button', { name: 'Restore, T-shirt · Black' }));

    expect(await screen.findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
    expect(announce).toHaveBeenCalledWith("Couldn't save. Check your internet and try again.");
    announce.mockRestore();
    expect(screen.getByRole('button', { name: 'Restore, T-shirt · Black' })).toBeOnTheScreen();
  });

  test('Delete for good confirms, deletes it with its photo and drops the row', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openStats();

    await fireEvent.press(screen.getByRole('button', { name: 'Delete for good, T-shirt · Black' }));
    expect(alert).toHaveBeenCalledWith('Delete this garment?', "Its photo is deleted too. This can't be undone.", expect.any(Array));
    expect(mockedDelete).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    expect(buttons.map((button) => button.text)).toEqual(['Cancel', 'Delete']);
    await act(async () => {
      buttons.find((button) => button.text === 'Delete')?.onPress?.();
      await Promise.resolve();
    });

    expect(mockedDelete).toHaveBeenCalledWith('user-1', DONATED_TEE);
    await waitFor(() => {
      expect(garmentNamed(DONATED_TEE)).toBeUndefined();
    });
    expect(screen.queryByTestId('donated-card')).not.toBeOnTheScreen();
    alert.mockRestore();
  });

  test('a failed delete keeps the row and says why, also to a screen reader', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockedDelete.mockResolvedValueOnce({ ok: false, error: 'network' });
    await openStats();

    await fireEvent.press(screen.getByRole('button', { name: 'Delete for good, T-shirt · Black' }));
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    await act(async () => {
      buttons.find((button) => button.text === 'Delete')?.onPress?.();
      await Promise.resolve();
    });

    expect(await screen.findByText("Couldn't delete. Check your internet and try again.")).toBeOnTheScreen();
    expect(announce).toHaveBeenCalledWith("Couldn't delete. Check your internet and try again.");
    expect(garmentNamed(DONATED_TEE)).toBeDefined();
    alert.mockRestore();
    announce.mockRestore();
  });
});

describe('cost per wear', () => {
  const priced = (id: string, price: number, currency: string) => (g: Garment) =>
    g.id === id ? { ...g, price, currency } : g;

  test('shows the best value and the forgotten priced piece, each opening its garment', async () => {
    mockSetGarments(CLOSET.map(priced(JEANS, 42, 'USD')).map(priced(OLD_COAT, 150, 'USD')));
    await openStats();

    expect(screen.getByRole('header', { name: 'Cost per wear' })).toBeOnTheScreen();
    expect(screen.getByText('Best value: Jeans · Blue, $2.00 per wear')).toBeOnTheScreen();
    expect(screen.getByText('Forgotten: Coat · Green, $150.00 and never worn')).toBeOnTheScreen();
    // One currency: no currency heading.
    expect(screen.queryByText('USD')).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('link', { name: 'Best value: Jeans · Blue, $2.00 per wear' }));
    expect(mockedPush).toHaveBeenCalledWith(`/garment/${JEANS}`);
    await fireEvent.press(screen.getByRole('link', { name: 'Forgotten: Coat · Green, $150.00 and never worn' }));
    expect(mockedPush).toHaveBeenCalledWith(`/garment/${OLD_COAT}`);
  });

  test('keeps each currency apart, under its code', async () => {
    mockSetGarments(CLOSET.map(priced(JEANS, 42, 'USD')).map(priced(SNEAKERS, 280000, 'COP')));
    await openStats();

    expect(screen.getByText('USD')).toBeOnTheScreen();
    expect(screen.getByText('COP')).toBeOnTheScreen();
    expect(screen.getByText('Best value: Jeans · Blue, $2.00 per wear')).toBeOnTheScreen();
    expect(screen.getByText(/^Best value: Sneakers · White, COP\s20,000 per wear$/)).toBeOnTheScreen();
  });

  test('no priced garment, no card', async () => {
    await openStats();

    expect(screen.queryByText('Cost per wear')).not.toBeOnTheScreen();
  });

  test('a donated priced garment does not count', async () => {
    mockSetGarments(CLOSET.map(priced(DONATED_TEE, 5, 'USD')));
    await openStats();

    expect(screen.queryByText('Cost per wear')).not.toBeOnTheScreen();
  });

  test('in Spanish', async () => {
    kvSet('locale-preference', 'es');
    mockSetGarments(CLOSET.map(priced(JEANS, 42, 'USD')).map(priced(OLD_COAT, 150, 'USD')));
    try {
      await render(
        <I18nProvider>
          <ClosetScreen />
        </I18nProvider>,
      );
      await fireEvent.press(screen.getByRole('tab', { name: 'Estadísticas' }));

      expect(await screen.findByRole('header', { name: 'Costo por uso' })).toBeOnTheScreen();
      expect(screen.getByText(/^Mejor valor: .+, 2,00\sUS\$ por uso$/)).toBeOnTheScreen();
      expect(screen.getByText(/^Olvidada: .+, 150,00\sUS\$ y sin usar$/)).toBeOnTheScreen();
    } finally {
      kvSet('locale-preference', 'system');
    }
  });
});

describe('selling a piece', () => {
  test('each unused piece offers Sell it beside Donate, opening its listing', async () => {
    await openStats();
    const row = within(screen.getByTestId(`unused-row-${OLD_COAT}`));
    expect(row.getByRole('button', { name: 'Donate, Coat · Green' })).toBeOnTheScreen();
    await fireEvent.press(row.getByRole('button', { name: 'Sell it, Coat · Green' }));
    expect(mockedPush).toHaveBeenCalledWith(`/sell/${OLD_COAT}`);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test('a sold piece is listed with the donated ones, tagged, and restored like them', async () => {
    mockSetGarments(CLOSET.map((g) => (g.id === DONATED_TEE ? { ...g, sold: true } : g)));
    await openStats();
    expect(within(screen.getByTestId('donated-card')).getByRole('header', { name: 'Donated and sold' })).toBeOnTheScreen();
    const row = within(screen.getByTestId(`donated-row-${DONATED_TEE}`));
    expect(row.getByText('Sold')).toBeOnTheScreen();
    await fireEvent.press(row.getByRole('button', { name: /^Restore/ }));
    expect(mockedUpdate).toHaveBeenCalledWith(DONATED_TEE, { status: 'available' });
    await waitFor(() => {
      expect(screen.queryByTestId('donated-card')).toBeNull();
    });
  });

  test('with nothing sold, the card has no tag', async () => {
    await openStats();
    expect(within(screen.getByTestId('donated-card')).queryByText('Sold')).toBeNull();
  });
});
