// The Closet tab's Diary segment (mockup 04 screen 3): a Monday-first month calendar with each
// worn day's outfit thumbnail, prev/next months, a tapped day's wears (pieces, occasion, score),
// deleting a wear (which also clears Today's "Logged ✓" when the wear is today's), adding a past day
// through Build, and an outfit photo per wear.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { router, useIsFocused } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import { clearDeletionMarker, markDeletion } from '../account/deletionMarker';
import ClosetScreen from '../app/(tabs)/closet';
import { signedPhotoUrls, type Garment } from '../closet/garmentRepository';
import { deletePhoto, prepareOutfitPhoto } from '../closet/upload/preparePhoto';
import { formatDayTitle, formatMonthTitle } from '../closet/dayLabels';
import { translate } from '../i18n';
import { kvRemove } from '../lib/kv';
import { enqueueWear, queuedWears, wearQueueKey } from '../outfits/wearQueue';
import { isWornToday, markWornToday } from '../outfits/wornToday';
import { readStoredWears, storedWearsKey, storeWears } from '../stats/storedWears';
import { attachWearPhoto, deleteWear, listWears, removeWearPhoto, type WearWithItems } from '../stats/wearsRepository';
import { garment } from '../test/garmentFixture';
import { palettes } from '../ui/theme';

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
const mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), setParams: jest.fn(), navigate: jest.fn() },
  useIsFocused: jest.fn(() => true),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
}));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-10-28' }));
jest.mock('../stats/wearsRepository', () => ({
  listWears: jest.fn(),
  deleteWear: jest.fn(),
  attachWearPhoto: jest.fn(),
  removeWearPhoto: jest.fn(),
  wearPhotoPath: (userId: string, wearId: string, variant: string) => `${userId}/wears/${wearId}/${variant}.webp`,
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/challengeClientsMock.ts
jest.mock('../challenges/challengeRepository', () => require('../test/challengeClientsMock'));
jest.mock('../closet/upload/preparePhoto', () => ({ prepareOutfitPhoto: jest.fn(), deletePhoto: jest.fn() }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/savedClientsMock.ts
jest.mock('../outfits/savedOutfits', () => require('../test/savedClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/outfitClientsMock.ts
jest.mock('../outfits/outfitRepository', () => require('../test/outfitClientsMock'));
jest.mock('../closet/garmentRepository', () => ({ updateGarment: jest.fn(), signedPhotoUrls: jest.fn() }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/householdProviderMock.tsx
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));

const mockRefresh = jest.fn(() => Promise.resolve());
const mockCloset: { garments: Garment[]; thumbUrls: Map<string, string> } = { garments: [], thumbUrls: new Map() };
jest.mock('../closet/ClosetProvider', () => ({
  useCloset: () => ({
    garments: mockCloset.garments,
    thumbUrls: mockCloset.thumbUrls,
    status: 'ready',
    refresh: mockRefresh,
    replaceLocal: () => undefined,
    removeLocal: () => undefined,
  }),
  usePendingPolling: jest.fn(),
}));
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

const BLOUSE = '00000000-0000-4000-8000-000000000001';
const JEANS = '00000000-0000-4000-8000-000000000002';
const SNEAKERS = '00000000-0000-4000-8000-000000000003';
const DRESS = '00000000-0000-4000-8000-000000000004';
const COAT = '00000000-0000-4000-8000-000000000005';
const TEE = '00000000-0000-4000-8000-000000000006';

const done = { extraction_status: 'done', reviewed_at: '2026-09-01T12:00:00.000Z' } as const;
const CLOSET: Garment[] = [
  garment({ ...done, id: BLOUSE, category: 'blouse', colors: ['white'], wear_count: 9, photo_version: 2 }),
  garment({ ...done, id: JEANS, category: 'jeans', colors: ['blue'], wear_count: 12 }),
  garment({ ...done, id: SNEAKERS, category: 'sneakers', colors: ['white'], wear_count: 14 }),
  garment({ ...done, id: DRESS, category: 'dress', colors: ['black'], wear_count: 3 }),
  garment({ ...done, id: COAT, category: 'coat', colors: ['camel'], wear_count: 2 }),
  // Donated since: its past wears still show in the diary.
  garment({ ...done, id: TEE, category: 't_shirt', colors: ['black'], wear_count: 4, status: 'donated' }),
];
const thumbUrl = (id: string) => `https://cdn.test/${id}/thumb.webp`;

const OFFICE_OUTFIT = [JEANS, BLOUSE, SNEAKERS];
const TODAY_WEAR: WearWithItems = { id: 'w-28', wornOn: '2026-10-28', occasion: 'office', score: 78, garmentIds: OFFICE_OUTFIT };

/**
 * October 2026 as in mockup 04: 18 worn days. Oct 21 has two wears, the dress outfit logged last
 * (listed first, as listWears returns them newest first). Oct 7 layers a coat over the tee.
 */
function october(): WearWithItems[] {
  const days = [1, 2, 4, 6, 7, 8, 10, 11, 13, 15, 16, 18, 20, 21, 23, 24, 27];
  const wears: WearWithItems[] = [TODAY_WEAR];
  for (const day of [...days].reverse()) {
    const wornOn = `2026-10-${String(day).padStart(2, '0')}`;
    if (day === 21) {
      wears.push(
        { id: 'w-21-late', wornOn, occasion: 'going_out', score: null, garmentIds: [SNEAKERS, DRESS] },
        { id: 'w-21-early', wornOn, occasion: 'home', score: 64, garmentIds: [TEE, JEANS, SNEAKERS] },
      );
    } else if (day === 7) {
      wears.push({ id: 'w-07', wornOn, occasion: null, score: 70, garmentIds: [COAT, JEANS, TEE, SNEAKERS] });
    } else {
      wears.push({ id: `w-${String(day)}`, wornOn, occasion: null, score: null, garmentIds: [JEANS, BLOUSE] });
    }
  }
  return wears;
}

// The device's text size (iOS Dynamic Type, Android font scale).
const mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

const mockedListWears = jest.mocked(listWears);
const mockedDeleteWear = jest.mocked(deleteWear);
const mockedAttach = jest.mocked(attachWearPhoto);
const mockedRemovePhoto = jest.mocked(removeWearPhoto);
const mockedSign = jest.mocked(signedPhotoUrls);
const mockedPrepare = jest.mocked(prepareOutfitPhoto);
/** Signs any path as `https://signed/<path>`, like Storage answering every object as present. */
const signAll = (paths: readonly string[]) => Promise.resolve(new Map(paths.map((path) => [path, `https://signed/${path}`])));

beforeEach(() => {
  jest.clearAllMocks();
  mockWindow.fontScale = 1;
  mockCloset.garments = CLOSET;
  mockCloset.thumbUrls = new Map(CLOSET.map((g) => [g.id, thumbUrl(g.id)]));
  mockedListWears.mockImplementation((from) => Promise.resolve(from === '2026-10-01' ? october() : []));
  mockedDeleteWear.mockResolvedValue({ ok: true });
  mockedSign.mockImplementation(signAll);
  for (const key of Object.keys(mockParams)) Reflect.deleteProperty(mockParams, key);
  kvRemove('outfit.worn.user-1');
  kvRemove(storedWearsKey('user-1'));
  kvRemove(wearQueueKey('user-1'));
});

/** The buttons of the last `Alert.alert` call. */
function lastAlertButtons(spy: jest.SpyInstance): AlertButton[] {
  const call = spy.mock.calls.at(-1) as [string, string, AlertButton[]] | undefined;
  if (call === undefined) throw new Error('no alert was shown');
  return call[2];
}

async function openDiary(): Promise<void> {
  await render(<ClosetScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Diary' }));
  await screen.findByText('19 outfits');
}

// expo-image hands its native view the source as a list.
const thumbSource = (day: string) =>
  (screen.getByTestId(`diary-thumb-${day}`).props.source as { uri: string; cacheKey: string }[])[0];
const hidden = { includeHiddenElements: true };
const wearCard = (id: string) => screen.getByTestId(`diary-wear-${id}`);

describe('month view', () => {
  test("October 2026 shows its 18 worn days, each with the latest wear's top or one-piece", async () => {
    await openDiary();

    expect(mockedListWears).toHaveBeenCalledWith('2026-10-01', '2026-10-31');
    expect(screen.getByRole('header', { name: 'October 2026' })).toBeOnTheScreen();
    // At a large text size the month title wraps between its arrows, and the count goes under it.
    expect(screen.getByRole('header', { name: 'October 2026' })).toHaveStyle({ flexShrink: 1 });
    expect(screen.getByTestId('diary-month-nav')).toHaveStyle({ flexShrink: 1 });
    expect(screen.getByTestId('diary-month-row')).toHaveStyle({ flexWrap: 'wrap' });
    // Five Monday-first weeks: Sep 28 – Nov 1, no trailing week of November only. The other months'
    // days are hidden from screen readers.
    expect(screen.getAllByTestId(/^diary-cell-/, hidden)).toHaveLength(35);
    expect(screen.getAllByTestId(/^diary-cell-/)).toHaveLength(31);
    expect(screen.getByTestId('diary-cell-2026-09-28', hidden)).toBeOnTheScreen();
    expect(screen.queryByTestId('diary-cell-2026-11-02', hidden)).toBeNull();

    expect(screen.getAllByTestId(/^diary-thumb-/)).toHaveLength(18);
    expect(screen.queryByTestId('diary-thumb-2026-10-03')).toBeNull();
    // The grid's disk-cache key, so the same file serves both.
    expect(thumbSource('2026-10-28')).toEqual({ uri: thumbUrl(BLOUSE), cacheKey: `${BLOUSE}:thumb:2` });
    // The top under the coat, not the coat.
    expect(thumbSource('2026-10-07')?.uri).toBe(thumbUrl(TEE));
    // Oct 21's latest wear is the dress (a one-piece).
    expect(thumbSource('2026-10-21')?.uri).toBe(thumbUrl(DRESS));

    expect(screen.getByTestId('diary-cell-2026-10-28')).toHaveProp(
      'accessibilityLabel',
      'Wednesday, October 28, Today, 1 outfit',
    );
    expect(screen.getByTestId('diary-cell-2026-10-21')).toHaveProp('accessibilityLabel', 'Wednesday, October 21, 2 outfits');
  });

  test('day numbers meet text contrast and stay inside their cells at a large text size', async () => {
    await openDiary();
    // Oct 3 is unworn, Oct 28 is worn: both read in the muted ink or darker, never the old light grey.
    const unworn = within(screen.getByTestId('diary-cell-2026-10-03')).getByText('3');
    expect(unworn).toHaveStyle({ color: palettes.light.muted });
    expect(unworn).toHaveProp('maxFontSizeMultiplier', 1.45);
    expect(within(screen.getByTestId('diary-cell-2026-10-28')).getByText('28')).toHaveProp('maxFontSizeMultiplier', 1.45);
    expect(screen.getByTestId('diary-thumb-2026-10-28')).toHaveStyle({ width: '58%' });
  });

  test('at the largest text size a worn day shrinks its thumbnail so the number and photo fit the cell', async () => {
    mockWindow.fontScale = 2;
    await openDiary();

    expect(screen.getByTestId('diary-thumb-2026-10-28')).toHaveStyle({ width: '46%' });
    expect(within(screen.getByTestId('diary-cell-2026-10-28')).getByText('28')).toHaveProp('maxFontSizeMultiplier', 1.45);
  });

  test('prev and next change the month and refetch; next stops at the current month', async () => {
    await openDiary();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByRole('header', { name: 'September 2026' })).toBeOnTheScreen();
    expect(mockedListWears).toHaveBeenLastCalledWith('2026-09-01', '2026-09-30');
    expect(await screen.findByText('No outfits logged this month')).toBeOnTheScreen();
    expect(screen.queryByText(/outfits?$/)).toBeNull();
    expect(screen.queryAllByTestId(/^diary-thumb-/)).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Next month' })).toBeEnabled();

    // August 2026 starts on a Saturday and needs all six weeks.
    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByRole('header', { name: 'August 2026' })).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^diary-cell-/, hidden)).toHaveLength(42);

    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByText('19 outfits')).toBeOnTheScreen();
    // October, September, August, September, October.
    expect(mockedListWears).toHaveBeenCalledTimes(5);
    expect(mockedListWears).toHaveBeenLastCalledWith('2026-10-01', '2026-10-31');
  });

  test('a fetched month is stored up to today', async () => {
    await openDiary();

    expect(readStoredWears('user-1')).toEqual({ from: '2026-10-01', to: '2026-10-28', wears: october() });
  });

  test('offline diary shows a stored month, and a month before the stored range shows the error', async () => {
    storeWears('user-1', '2026-10-01', '2026-10-28', october());
    mockedListWears.mockRejectedValue(new Error('offline'));
    await render(<ClosetScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Diary' }));

    expect(await screen.findByText('19 outfits')).toBeOnTheScreen();
    expect(screen.getByText('Offline — your history as of October 28.')).toBeOnTheScreen();
    for (const button of screen.getAllByRole('button', { name: 'Delete' })) expect(button).toBeDisabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByText("Couldn't load your outfit history. Check your internet and try again.")).toBeOnTheScreen();
  });

  test("a month's late answer never replaces the month switched to", async () => {
    let finishOctober: (wears: WearWithItems[]) => void = () => undefined;
    mockedListWears.mockImplementation((from) =>
      from === '2026-10-01'
        ? new Promise((resolve) => {
            finishOctober = resolve;
          })
        : Promise.resolve([]),
    );
    await render(<ClosetScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Diary' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByText('No outfits logged this month')).toBeOnTheScreen();
    await act(async () => {
      finishOctober(october());
      await Promise.resolve();
    });

    expect(screen.getByRole('header', { name: 'September 2026' })).toBeOnTheScreen();
    expect(screen.getByText('No outfits logged this month')).toBeOnTheScreen();
    expect(screen.queryByText('19 outfits')).toBeNull();
  });

  test('offline, a queued wear can still be deleted while the sent ones wait for the connection', async () => {
    storeWears('user-1', '2026-10-01', '2026-10-28', october());
    enqueueWear('user-1', { wearId: 'queued-1', garmentIds: [JEANS], wornOn: '2026-10-28', occasion: null, score: null });
    mockedListWears.mockRejectedValue(new Error('offline'));
    const alert = jest.spyOn(Alert, 'alert');
    await render(<ClosetScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Diary' }));
    expect(await screen.findByText('20 outfits')).toBeOnTheScreen();

    expect(within(wearCard('w-28')).getByRole('button', { name: 'Delete' })).toBeDisabled();
    const queued = within(wearCard('queued-1')).getByRole('button', { name: 'Delete' });
    expect(queued).toBeEnabled();
    await fireEvent.press(queued);
    await act(() => {
      lastAlertButtons(alert).find((button) => button.style === 'destructive')?.onPress?.();
    });

    expect(queuedWears('user-1')).toEqual([]);
    expect(mockedDeleteWear).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  test('a load failure shows the error instead of the count', async () => {
    mockedListWears.mockRejectedValue(new Error('offline'));
    await render(<ClosetScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Diary' }));

    expect(await screen.findByText("Couldn't load your outfit history. Check your internet and try again.")).toBeOnTheScreen();
    expect(screen.queryByText('No outfits logged this month')).toBeNull();
  });
});

describe('day detail', () => {
  test("opens on the latest worn day; tapping a day shows its wears' pieces, occasion and score", async () => {
    await openDiary();

    const today = wearCard('w-28');
    expect(within(today).getByText('Wednesday 28')).toBeOnTheScreen();
    expect(within(today).getByText('Office · 78%')).toBeOnTheScreen();
    // At a large text size the occasion and score wrap under the day instead of squeezing it.
    expect(within(today).getByText('Wednesday 28').parent).toHaveStyle({ flexWrap: 'wrap' });
    for (const id of OFFICE_OUTFIT) {
      expect(within(today).getByTestId(`outfit-piece-${id}`)).toBeOnTheScreen();
    }
    expect(within(today).getByLabelText('Blouse · White, 9 wears')).toBeOnTheScreen();
    expect(screen.getByTestId('diary-cell-2026-10-28')).toBeSelected();

    await fireEvent.press(screen.getByTestId('diary-cell-2026-10-21'));
    expect(screen.getByTestId('diary-cell-2026-10-21')).toBeSelected();
    expect(screen.queryByTestId('diary-wear-w-28')).toBeNull();

    // Both of the day's wears, the latest first; no score means no "· %".
    const late = wearCard('w-21-late');
    expect(within(late).getByText('Going out')).toBeOnTheScreen();
    expect(within(late).getByTestId(`outfit-piece-${DRESS}`)).toBeOnTheScreen();
    const early = wearCard('w-21-early');
    expect(within(early).getByText('Home · 64%')).toBeOnTheScreen();
    // A donated piece's past wear still shows it.
    expect(within(early).getByTestId(`outfit-piece-${TEE}`)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('diary-cell-2026-10-07'));
    expect(within(wearCard('w-07')).getByText('70%')).toBeOnTheScreen();
  });

  test('an unworn day is not a button', async () => {
    await openDiary();
    expect(screen.getByTestId('diary-cell-2026-10-03')).not.toHaveProp('accessibilityRole', 'button');
    expect(screen.getByTestId('diary-cell-2026-10-28')).toHaveProp('accessibilityRole', 'button');
  });
});

describe('deleting a wear', () => {
  test("today's wear: confirms, deletes, then clears Today's Logged ✓ and refreshes the month and the closet", async () => {
    markWornToday('user-1', '2026-10-28', [BLOUSE, SNEAKERS, JEANS]);
    const alert = jest.spyOn(Alert, 'alert');
    let finish: (value: { ok: true }) => void = () => undefined;
    mockedDeleteWear.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await openDiary();
    mockedListWears.mockResolvedValue(october().filter((w) => w.id !== 'w-28'));

    await fireEvent.press(within(wearCard('w-28')).getByRole('button', { name: 'Delete' }));
    expect(alert).toHaveBeenCalledWith('Delete this outfit?', expect.any(String), expect.any(Array));
    const confirm = lastAlertButtons(alert).find((button) => button.style === 'destructive');
    expect(confirm?.text).toBe('Delete');

    await act(() => {
      confirm?.onPress?.();
    });
    expect(mockedDeleteWear).toHaveBeenCalledWith('user-1', 'w-28');
    // Still logged until the delete succeeds.
    expect(isWornToday('user-1', '2026-10-28', OFFICE_OUTFIT)).toBe(true);

    await act(async () => {
      finish({ ok: true });
      await Promise.resolve();
    });
    expect(isWornToday('user-1', '2026-10-28', OFFICE_OUTFIT)).toBe(false);
    expect(await screen.findByText('18 outfits')).toBeOnTheScreen();
    expect(mockedListWears).toHaveBeenCalledTimes(2);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('diary-thumb-2026-10-28')).toBeNull();
    expect(screen.queryByTestId('diary-wear-w-28')).toBeNull();
    alert.mockRestore();
  });

  test('a wear queued offline shows on its day, and Delete removes it from the queue without a request', async () => {
    enqueueWear('user-1', { wearId: 'queued-1', garmentIds: [JEANS], wornOn: '2026-10-28', occasion: null, score: null });
    markWornToday('user-1', '2026-10-28', [JEANS]);
    const alert = jest.spyOn(Alert, 'alert');
    await render(<ClosetScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Diary' }));
    expect(await screen.findByText('20 outfits')).toBeOnTheScreen();

    await fireEvent.press(within(wearCard('queued-1')).getByRole('button', { name: 'Delete' }));
    const confirm = lastAlertButtons(alert).find((button) => button.style === 'destructive');
    await act(() => {
      confirm?.onPress?.();
    });

    expect(mockedDeleteWear).not.toHaveBeenCalled();
    expect(queuedWears('user-1')).toEqual([]);
    expect(isWornToday('user-1', '2026-10-28', [JEANS])).toBe(false);
    expect(await screen.findByText('19 outfits')).toBeOnTheScreen();
    alert.mockRestore();
  });

  test('a double tap on Delete asks once and deletes once', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    let finish: (value: { ok: true }) => void = () => undefined;
    mockedDeleteWear.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await openDiary();

    const remove = within(wearCard('w-28')).getByRole('button', { name: 'Delete' });
    await fireEvent.press(remove);
    const confirm = lastAlertButtons(alert).find((button) => button.style === 'destructive');
    await act(() => {
      confirm?.onPress?.();
      confirm?.onPress?.();
    });
    await fireEvent.press(remove);

    expect(mockedDeleteWear).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish({ ok: true });
      await Promise.resolve();
    });
    alert.mockRestore();
  });

  test("an earlier day's wear leaves Today's record alone; cancelling deletes nothing", async () => {
    markWornToday('user-1', '2026-10-28', [JEANS, TEE, SNEAKERS]);
    const alert = jest.spyOn(Alert, 'alert');
    await openDiary();
    await fireEvent.press(screen.getByTestId('diary-cell-2026-10-21'));

    await fireEvent.press(within(wearCard('w-21-early')).getByRole('button', { name: 'Delete' }));
    await act(() => {
      lastAlertButtons(alert)
        .find((button) => button.style === 'cancel')
        ?.onPress?.();
    });
    expect(mockedDeleteWear).not.toHaveBeenCalled();

    await fireEvent.press(within(wearCard('w-21-early')).getByRole('button', { name: 'Delete' }));
    await act(async () => {
      lastAlertButtons(alert)
        .find((button) => button.style === 'destructive')
        ?.onPress?.();
      await Promise.resolve();
    });
    expect(mockedDeleteWear).toHaveBeenCalledWith('user-1', 'w-21-early');
    expect(isWornToday('user-1', '2026-10-28', [JEANS, TEE, SNEAKERS])).toBe(true);
    alert.mockRestore();
  });

  test('a failed delete keeps the wear and shows the error', async () => {
    markWornToday('user-1', '2026-10-28', OFFICE_OUTFIT);
    mockedDeleteWear.mockResolvedValue({ ok: false, error: 'network' });
    const alert = jest.spyOn(Alert, 'alert');
    await openDiary();

    await fireEvent.press(within(wearCard('w-28')).getByRole('button', { name: 'Delete' }));
    await act(async () => {
      lastAlertButtons(alert)
        .find((button) => button.style === 'destructive')
        ?.onPress?.();
      await Promise.resolve();
    });

    expect(await screen.findByText("Couldn't delete this outfit. Check your internet and try again.")).toBeOnTheScreen();
    expect(wearCard('w-28')).toBeOnTheScreen();
    expect(screen.getByText('19 outfits')).toBeOnTheScreen();
    expect(isWornToday('user-1', '2026-10-28', OFFICE_OUTFIT)).toBe(true);
    expect(mockedListWears).toHaveBeenCalledTimes(1);
    expect(mockRefresh).not.toHaveBeenCalled();
    alert.mockRestore();
  });
});

describe('empty and localized', () => {
  test('an empty month says so, in English and Spanish', async () => {
    mockedListWears.mockResolvedValue([]);
    await render(<ClosetScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Diary' }));

    expect(await screen.findByText('No outfits logged this month')).toBeOnTheScreen();
    expect(screen.queryAllByTestId(/^diary-thumb-/)).toHaveLength(0);
    expect(screen.queryAllByTestId(/^diary-wear-/)).toHaveLength(0);
    expect(translate('es', 'diary.empty')).toBe('Sin outfits registrados este mes');
  });

  test('month and day titles follow the locale, capitalized for Spanish', () => {
    expect(formatMonthTitle('en', 2026, 10)).toBe('October 2026');
    expect(formatMonthTitle('es', 2026, 10)).toBe('Octubre 2026');
    expect(formatDayTitle('en', '2026-10-28')).toBe('Wednesday 28');
    expect(formatDayTitle('es', '2026-10-27')).toBe('Martes 27');
    expect(translate('es', 'diary.outfits.other', { count: 18 })).toBe('18 outfits');
  });
});

describe('adding a past day', () => {
  test('"Add a past day" opens Build on yesterday when today is the day shown', async () => {
    await openDiary();

    await fireEvent.press(screen.getByRole('button', { name: 'Add a past day' }));

    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/build', params: { logFor: '2026-10-27' } });
  });

  test('with an earlier day picked it opens Build on that day', async () => {
    await openDiary();
    await fireEvent.press(screen.getByTestId('diary-cell-2026-10-21'));

    await fireEvent.press(screen.getByRole('button', { name: 'Add a past day' }));

    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/build', params: { logFor: '2026-10-21' } });
  });

  test('a link to a day (Build after logging, the garment history) opens its month on that day', async () => {
    const september: WearWithItems = { id: 'w-sep', wornOn: '2026-09-14', occasion: null, score: null, garmentIds: [JEANS, BLOUSE] };
    mockedListWears.mockImplementation((from) => Promise.resolve(from === '2026-09-01' ? [september] : from === '2026-10-01' ? october() : []));
    Object.assign(mockParams, { segment: 'diary', day: '2026-09-14' });
    await render(<ClosetScreen />);

    expect(await screen.findByRole('header', { name: 'September 2026' })).toBeOnTheScreen();
    expect(within(await screen.findByTestId('diary-wear-w-sep')).getByText('Monday 14')).toBeOnTheScreen();
    expect(router.setParams).toHaveBeenCalledWith(expect.objectContaining({ day: undefined }));
  });
});

test("a day link is used once: back from another segment, the Diary opens on this month again", async () => {
  const september: WearWithItems = { id: 'w-sep', wornOn: '2026-09-14', occasion: null, score: null, garmentIds: [JEANS, BLOUSE] };
  mockedListWears.mockImplementation((from) => Promise.resolve(from === '2026-09-01' ? [september] : from === '2026-10-01' ? october() : []));
  Object.assign(mockParams, { segment: 'diary', day: '2026-09-14' });
  const view = await render(<ClosetScreen />);
  await screen.findByRole('header', { name: 'September 2026' });
  for (const key of Object.keys(mockParams)) Reflect.deleteProperty(mockParams, key);
  await view.rerender(<ClosetScreen />);

  await fireEvent.press(screen.getByRole('tab', { name: 'Saved' }));
  await fireEvent.press(screen.getByRole('tab', { name: 'Diary' }));

  expect(await screen.findByRole('header', { name: 'October 2026' })).toBeOnTheScreen();
});

describe('the outfit photo', () => {
  const PHOTO_AT = '2026-10-21T20:00:00+00:00';
  const withPhoto = () => october().map((wear) => (wear.id === 'w-21-early' ? { ...wear, photoAt: PHOTO_AT } : wear));
  const photoSheet = () => screen.getByTestId('wear-photo');

  async function openDay21(): Promise<void> {
    mockedListWears.mockImplementation((from) => Promise.resolve(from === '2026-10-01' ? withPhoto() : []));
    await openDiary();
    await fireEvent.press(screen.getByTestId('diary-cell-2026-10-21'));
  }

  test("a wear with a photo shows its thumbnail, cached by the photo's time", async () => {
    await openDay21();

    const thumb = await within(wearCard('w-21-early')).findByTestId('diary-photo-w-21-early');
    expect((thumb.props.source as { uri: string; cacheKey: string }[])[0]).toEqual({
      uri: 'https://signed/user-1/wears/w-21-early/thumb.webp',
      cacheKey: `w-21-early:thumb:${PHOTO_AT}`,
    });
    expect(within(wearCard('w-21-late')).queryByTestId('diary-photo-w-21-late')).toBeNull();
    expect(within(wearCard('w-21-late')).getByRole('button', { name: 'Add a photo' })).toBeOnTheScreen();
  });

  test('tapping the thumbnail opens it larger, with Replace, Remove and Close', async () => {
    await openDay21();

    await fireEvent.press(await within(wearCard('w-21-early')).findByRole('button', { name: 'Outfit photo. Opens it larger' }));

    const full = await within(photoSheet()).findByTestId('wear-photo-full');
    expect((full.props.source as { uri: string }[])[0]?.uri).toBe('https://signed/user-1/wears/w-21-early/full.webp');
    expect(within(photoSheet()).getByRole('button', { name: 'Replace photo' })).toBeOnTheScreen();
    expect(within(photoSheet()).getByRole('button', { name: 'Remove photo' })).toBeOnTheScreen();
    await fireEvent.press(within(photoSheet()).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('wear-photo-full')).toBeNull();
  });

  test('a photo from the gallery is prepared, attached and shown; the picked copy and the prepared files are deleted', async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///picked.jpg' }],
    } as ImagePicker.ImagePickerResult);
    mockedPrepare.mockResolvedValue({ fullUri: 'file:///cache/full.webp', thumbUri: 'file:///cache/thumb.webp' });
    mockedAttach.mockResolvedValue({ ok: true, photoAt: '2026-10-28T21:00:00+00:00' });
    await openDiary();

    await fireEvent.press(within(wearCard('w-28')).getByRole('button', { name: 'Add a photo' }));
    await act(async () => {
      await fireEvent.press(within(photoSheet()).getByRole('button', { name: 'Choose from your gallery' }));
    });

    expect(mockedPrepare).toHaveBeenCalledWith('file:///picked.jpg');
    expect(mockedAttach).toHaveBeenCalledWith('user-1', 'w-28', { fullUri: 'file:///cache/full.webp', thumbUri: 'file:///cache/thumb.webp' });
    expect(jest.mocked(deletePhoto).mock.calls.map(([uri]) => uri).sort()).toEqual([
      'file:///cache/full.webp',
      'file:///cache/thumb.webp',
      'file:///picked.jpg',
    ]);
    const thumb = await within(wearCard('w-28')).findByTestId('diary-photo-w-28');
    expect((thumb.props.source as { cacheKey: string }[])[0]?.cacheKey).toBe('w-28:thumb:2026-10-28T21:00:00+00:00');
  });

  test('the camera asks for permission first and says so when refused', async () => {
    jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({ granted: false } as ImagePicker.CameraPermissionResponse);
    await openDiary();

    await fireEvent.press(within(wearCard('w-28')).getByRole('button', { name: 'Add a photo' }));
    await act(async () => {
      await fireEvent.press(within(photoSheet()).getByRole('button', { name: 'Take a photo' }));
    });

    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    expect(within(wearCard('w-28')).getByText("Allow the camera in your phone's settings to take a photo.")).toBeOnTheScreen();
  });

  test('a photo that could not be saved says so, and the wear keeps no photo', async () => {
    jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({ granted: true } as ImagePicker.CameraPermissionResponse);
    jest.mocked(ImagePicker.launchCameraAsync).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///shot.jpg' }],
    } as ImagePicker.ImagePickerResult);
    mockedPrepare.mockResolvedValue({ fullUri: 'file:///cache/full.webp', thumbUri: 'file:///cache/thumb.webp' });
    mockedAttach.mockResolvedValue({ ok: false, error: 'network' });
    await openDiary();

    await fireEvent.press(within(wearCard('w-28')).getByRole('button', { name: 'Add a photo' }));
    await act(async () => {
      await fireEvent.press(within(photoSheet()).getByRole('button', { name: 'Take a photo' }));
    });

    expect(within(wearCard('w-28')).getByText("Couldn't save the photo. Check your internet and try again.")).toBeOnTheScreen();
    expect(within(wearCard('w-28')).queryByTestId('diary-photo-w-28')).toBeNull();
    // Nothing is kept for a retry: the shot and the prepared pair go.
    expect(jest.mocked(deletePhoto).mock.calls.map(([uri]) => uri).sort()).toEqual([
      'file:///cache/full.webp',
      'file:///cache/thumb.webp',
      'file:///shot.jpg',
    ]);
  });

  test('while an account deletion on this phone is unconfirmed, no photo reaches storage', async () => {
    markDeletion('user-1', 'deleting');
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///picked.jpg' }],
    } as ImagePicker.ImagePickerResult);
    await openDiary();

    await fireEvent.press(within(wearCard('w-28')).getByRole('button', { name: 'Add a photo' }));
    await act(async () => {
      await fireEvent.press(within(photoSheet()).getByRole('button', { name: 'Choose from your gallery' }));
    });
    clearDeletionMarker('user-1');

    expect(mockedAttach).not.toHaveBeenCalled();
    expect(within(wearCard('w-28')).getByText("Couldn't save the photo. Try again.")).toBeOnTheScreen();
    expect(jest.mocked(deletePhoto)).toHaveBeenCalledWith('file:///picked.jpg');
  });

  /** Picks a photo from the gallery for a wear; the attach stays pending until the returned call. */
  async function startSaving(open: () => Promise<void>, photoAt: string): Promise<() => Promise<void>> {
    let finish: (value: { ok: true; photoAt: string }) => void = () => undefined;
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///picked.jpg' }],
    } as ImagePicker.ImagePickerResult);
    mockedPrepare.mockResolvedValue({ fullUri: 'file:///cache/full.webp', thumbUri: 'file:///cache/thumb.webp' });
    mockedAttach.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await open();
    await act(async () => {
      await fireEvent.press(within(photoSheet()).getByRole('button', { name: 'Choose from your gallery' }));
    });
    return async () => {
      await act(async () => {
        finish({ ok: true, photoAt });
        await Promise.resolve();
      });
    };
  }
  const OPEN = { name: 'Outfit photo. Opens it larger' };
  const replaceEarly = async () => {
    await fireEvent.press(await within(wearCard('w-21-early')).findByRole('button', OPEN));
    await fireEvent.press(within(photoSheet()).getByRole('button', { name: 'Replace photo' }));
  };

  test('while a photo is saving, its wear can be neither deleted nor given another photo; other wears can', async () => {
    await openDay21();
    const finish = await startSaving(replaceEarly, '2026-10-28T21:00:00+00:00');

    expect(within(wearCard('w-21-early')).getByText('Saving the photo…')).toBeOnTheScreen();
    expect(within(wearCard('w-21-early')).getByRole('button', { name: 'Delete' })).toBeDisabled();
    await fireEvent.press(within(wearCard('w-21-early')).getByRole('button', OPEN));
    expect(within(photoSheet()).getByRole('button', { name: 'Replace photo' })).toBeDisabled();
    expect(within(photoSheet()).getByRole('button', { name: 'Remove photo' })).toBeDisabled();
    await fireEvent.press(within(photoSheet()).getByRole('button', { name: 'Close' }));
    expect(within(wearCard('w-21-late')).getByRole('button', { name: 'Delete' })).toBeEnabled();

    // A second photo, for the day's other wear: each keeps its own state.
    const finishLate = await startSaving(async () => {
      await fireEvent.press(within(wearCard('w-21-late')).getByRole('button', { name: 'Add a photo' }));
    }, '2026-10-28T21:05:00+00:00');
    await finishLate();
    expect(within(wearCard('w-21-late')).getByRole('button', { name: 'Delete' })).toBeEnabled();
    expect(within(wearCard('w-21-early')).getByRole('button', { name: 'Delete' })).toBeDisabled();

    await finish();
    expect(within(wearCard('w-21-early')).getByRole('button', { name: 'Delete' })).toBeEnabled();
  });

  test('while a wear is being deleted, no photo can be added to it', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    mockedDeleteWear.mockReturnValue(new Promise(() => undefined));
    await openDiary();

    await fireEvent.press(within(wearCard('w-28')).getByRole('button', { name: 'Delete' }));
    await act(() => {
      lastAlertButtons(alert).find((button) => button.style === 'destructive')?.onPress?.();
    });

    expect(within(wearCard('w-28')).getByRole('button', { name: 'Add a photo' })).toBeDisabled();
    alert.mockRestore();
  });

  test('after Replace the old thumbnail never shows under the new photo: empty until the new one is signed', async () => {
    const thumb = () => within(wearCard('w-21-early')).queryByTestId('diary-photo-w-21-early');
    await openDay21();
    await within(wearCard('w-21-early')).findByTestId('diary-photo-w-21-early');
    const finish = await startSaving(replaceEarly, '2026-10-28T21:00:00+00:00');
    let sign: (urls: Map<string, string>) => void = () => undefined;
    mockedSign.mockReturnValue(
      new Promise((resolve) => {
        sign = resolve;
      }),
    );

    await finish();
    expect(thumb()).toBeNull();

    await act(async () => {
      sign(new Map([['user-1/wears/w-21-early/thumb.webp', 'https://signed/new']]));
      await Promise.resolve();
    });
    expect((thumb()?.props.source as { uri: string; cacheKey: string }[])[0]).toEqual({
      uri: 'https://signed/new',
      cacheKey: 'w-21-early:thumb:2026-10-28T21:00:00+00:00',
    });
  });

  test('a thumbnail that could not be signed is signed again when the Diary is opened again', async () => {
    mockedSign.mockRejectedValue(new Error('offline'));
    mockedListWears.mockImplementation((from) => Promise.resolve(from === '2026-10-01' ? withPhoto() : []));
    const view = await render(<ClosetScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Diary' }));
    await screen.findByText('19 outfits');
    await fireEvent.press(screen.getByTestId('diary-cell-2026-10-21'));
    expect(within(wearCard('w-21-early')).queryByTestId('diary-photo-w-21-early')).toBeNull();

    mockedSign.mockImplementation(signAll);
    jest.mocked(useIsFocused).mockReturnValue(false);
    await view.rerender(<ClosetScreen />);
    jest.mocked(useIsFocused).mockReturnValue(true);
    await view.rerender(<ClosetScreen />);

    expect(await within(wearCard('w-21-early')).findByTestId('diary-photo-w-21-early')).toBeOnTheScreen();
  });

  test('on a small phone the photo gives way, so its buttons stay on screen; the card wraps its own', async () => {
    await openDay21();
    await fireEvent.press(await within(wearCard('w-21-early')).findByRole('button', OPEN));

    expect(screen.getByTestId('wear-photo-view')).toHaveStyle({ flexShrink: 1 });
    expect(screen.getByTestId('wear-photo-frame')).toHaveStyle({ flexShrink: 1 });
    // Two 8 pt hit slops: "Add a photo" and Delete never share a touch.
    expect(screen.getByTestId('diary-footer-w-21-early')).toHaveStyle({ flexWrap: 'wrap', gap: 16 });
  });

  test('Remove asks first, then removes the photo and the wear stays', async () => {
    mockedRemovePhoto.mockResolvedValue({ ok: true });
    await openDay21();

    await fireEvent.press(await within(wearCard('w-21-early')).findByRole('button', { name: 'Outfit photo. Opens it larger' }));
    await fireEvent.press(within(photoSheet()).getByRole('button', { name: 'Remove photo' }));
    expect(within(photoSheet()).getByText('The outfit stays in your diary.')).toBeOnTheScreen();
    expect(mockedRemovePhoto).not.toHaveBeenCalled();
    await act(async () => {
      await fireEvent.press(within(photoSheet()).getByRole('button', { name: 'Remove photo' }));
    });

    expect(mockedRemovePhoto).toHaveBeenCalledWith('user-1', 'w-21-early');
    expect(within(wearCard('w-21-early')).queryByTestId('diary-photo-w-21-early')).toBeNull();
    expect(within(wearCard('w-21-early')).getByRole('button', { name: 'Add a photo' })).toBeOnTheScreen();
  });

  test('a wear still waiting to sync offers no photo yet', async () => {
    enqueueWear('user-1', { wearId: 'queued-1', garmentIds: [JEANS], wornOn: '2026-10-28', occasion: null, score: null });
    await render(<ClosetScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Diary' }));
    await screen.findByText('20 outfits');

    expect(within(wearCard('queued-1')).queryByRole('button', { name: 'Add a photo' })).toBeNull();
    expect(within(wearCard('queued-1')).getByText('You can add a photo once this outfit syncs.')).toBeOnTheScreen();
  });

  test('deleting a wear with a photo says the photo goes too', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    await openDay21();

    await fireEvent.press(within(wearCard('w-21-early')).getByRole('button', { name: 'Delete' }));

    expect(alert).toHaveBeenCalledWith(
      'Delete this outfit?',
      'It leaves your diary with its photo, and each of its pieces loses one wear.',
      expect.any(Array),
    );
    alert.mockRestore();
  });
});
