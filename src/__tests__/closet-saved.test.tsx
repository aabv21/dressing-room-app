// The Closet tab's Saved segment: the saved outfits newest first, each with its pieces, saved date
// and score, and Rate, "I'll wear it" (with Undo) and Delete; offline, the stored list.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import ClosetScreen from '../app/(tabs)/closet';
import type { Garment } from '../closet/garmentRepository';
import { kvRemove } from '../lib/kv';
import { logWear } from '../outfits/outfitRepository';
import { deleteSavedOutfit, listSavedOutfits, renameSavedOutfit, type SavedOutfit } from '../outfits/savedOutfits';
import { readStoredSaved, storedSavedKey, storeSaved } from '../outfits/storedSaved';
import { fetchPublicAppConfig } from '../lib/publicAppConfig';
import { wearQueueKey } from '../outfits/wearQueue';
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
  router: { push: jest.fn(), setParams: jest.fn(), navigate: jest.fn() },
  useIsFocused: jest.fn(() => true),
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-11-21' }));
jest.mock('../stats/wearsRepository', () => ({ listWears: jest.fn(() => new Promise(() => undefined)), deleteWear: jest.fn() }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/challengeClientsMock.ts
jest.mock('../challenges/challengeRepository', () => require('../test/challengeClientsMock'));
jest.mock('../outfits/savedOutfits', () => ({ listSavedOutfits: jest.fn(), deleteSavedOutfit: jest.fn(), renameSavedOutfit: jest.fn() }));
jest.mock('../outfits/outfitRepository', () => ({ logWear: jest.fn() }));
jest.mock('../closet/garmentRepository', () => ({ updateGarment: jest.fn() }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/householdProviderMock.tsx
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));

const mockRefresh = jest.fn(() => Promise.resolve());
const mockCloset: { garments: Garment[] } = { garments: [] };
jest.mock('../closet/ClosetProvider', () => ({
  useCloset: () => ({
    garments: mockCloset.garments,
    thumbUrls: new Map<string, string>(),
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
const BAG = '00000000-0000-4000-8000-000000000005';

const done = { extraction_status: 'done', reviewed_at: '2026-09-01T12:00:00.000Z' } as const;
const CLOSET: Garment[] = [
  garment({ ...done, id: BLOUSE, category: 'blouse', colors: ['white'] }),
  garment({ ...done, id: JEANS, category: 'jeans', colors: ['blue'] }),
  garment({ ...done, id: SNEAKERS, category: 'sneakers', colors: ['white'] }),
  garment({ ...done, id: DRESS, category: 'dress', colors: ['black'] }),
  garment({ ...done, id: BAG, category: 'bag', colors: ['brown'], status: 'laundry' }),
];

const NEWEST: SavedOutfit = {
  id: 'o-2',
  savedAt: '2026-11-20T15:00:00Z',
  score: 82,
  garmentIds: [JEANS, BLOUSE, SNEAKERS],
  name: null,
  occasion: null,
};
const OLDER: SavedOutfit = { id: 'o-1', savedAt: '2026-10-03T15:00:00Z', score: null, garmentIds: [DRESS, SNEAKERS], name: null, occasion: null };

const mockedList = jest.mocked(listSavedOutfits);
const mockedDelete = jest.mocked(deleteSavedOutfit);
const mockedRename = jest.mocked(renameSavedOutfit);
const mockedLogWear = jest.mocked(logWear);

// The same day as `localDate` above: a saved date shows its year once the real year is another.
beforeAll(() => {
  jest.useFakeTimers({
    now: new Date(2026, 10, 21, 10, 0),
    doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
  });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockCloset.garments = CLOSET;
  mockedList.mockResolvedValue([NEWEST, OLDER]);
  mockedDelete.mockResolvedValue({ ok: true });
  mockedRename.mockResolvedValue({ ok: true });
  mockedLogWear.mockResolvedValue({ ok: true });
  jest.mocked(randomUUID).mockReturnValue('wear-1');
  kvRemove(storedSavedKey('user-1'));
  kvRemove('outfit.worn.user-1');
  kvRemove(wearQueueKey('user-1'));
});

function lastAlertButtons(spy: jest.SpyInstance): AlertButton[] {
  const call = spy.mock.calls.at(-1) as [string, string, AlertButton[]] | undefined;
  if (call === undefined) throw new Error('no alert was shown');
  return call[2];
}

async function openSaved(): Promise<void> {
  await render(<ClosetScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Saved' }));
  await screen.findByTestId('saved-outfit-o-2');
}

const card = (id: string) => screen.getByTestId(`saved-outfit-${id}`);

test('lists the saved outfits newest first, with the saved date, the score when known and the pieces', async () => {
  await openSaved();

  const cards = screen.getAllByTestId(/^saved-outfit-/);
  expect(cards.map((c) => c.props.testID as string)).toEqual(['saved-outfit-o-2', 'saved-outfit-o-1']);
  expect(within(card('o-2')).getByText('Saved November 20')).toBeOnTheScreen();
  expect(within(card('o-2')).getByText('82%')).toBeOnTheScreen();
  expect(within(card('o-1')).getByText('Saved October 3')).toBeOnTheScreen();
  expect(within(card('o-1')).queryByText(/%$/)).toBeNull();
  expect(within(card('o-2')).getByText('Blouse · White')).toBeOnTheScreen();
  expect(screen.getByText('2 saved outfits')).toBeOnTheScreen();
  // Stored for offline use.
  expect(readStoredSaved('user-1')).toEqual([NEWEST, OLDER]);
});

test('"Edit in Build" opens the saved outfit in Build, naming it for "Save changes"', async () => {
  await openSaved();

  await fireEvent.press(within(card('o-2')).getByRole('button', { name: 'Edit in Build' }));

  expect(router.navigate).toHaveBeenCalledWith({
    pathname: '/build',
    params: { ids: [JEANS, BLOUSE, SNEAKERS].join(','), saved: 'o-2', link: expect.any(String) as unknown },
  });
});

test('Rate opens the rating for that outfit', async () => {
  await openSaved();

  await fireEvent.press(within(card('o-2')).getByRole('button', { name: 'Rate' }));

  expect(router.push).toHaveBeenCalledWith({ pathname: '/rate', params: { ids: NEWEST.garmentIds.join(',') } });
});

test("I'll wear it logs the outfit with its score, then offers Undo", async () => {
  await openSaved();

  await fireEvent.press(within(card('o-2')).getByRole('button', { name: "I'll wear it" }));

  expect(mockedLogWear).toHaveBeenCalledWith(
    expect.objectContaining({ wearId: 'wear-1', garmentIds: NEWEST.garmentIds, wornOn: '2026-11-21', occasion: null, score: 82 }),
  );
  expect(await within(card('o-2')).findByRole('button', { name: 'Logged ✓' })).toBeDisabled();
  expect(within(card('o-2')).getByRole('button', { name: 'Undo' })).toBeOnTheScreen();
  // The other outfit is untouched.
  expect(within(card('o-1')).getByRole('button', { name: "I'll wear it" })).toBeEnabled();
});

test("a saved outfit worn today keeps Logged ✓ after the wear sends a piece to the laundry", async () => {
  const view = await render(<ClosetScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Saved' }));
  await screen.findByTestId('saved-outfit-o-2');
  await fireEvent.press(within(card('o-2')).getByRole('button', { name: "I'll wear it" }));
  expect(await within(card('o-2')).findByRole('button', { name: 'Logged ✓' })).toBeDisabled();

  mockCloset.garments = CLOSET.map((g) => (g.id === BLOUSE ? { ...g, status: 'laundry', laundry_wear_id: 'wear-1' } : g));
  await view.rerender(<ClosetScreen />);

  expect(within(card('o-2')).getByRole('button', { name: 'Logged ✓' })).toBeDisabled();
  expect(within(card('o-2')).queryByText("Some pieces aren't available")).toBeNull();
});

test("I'll wear it logs only the pieces still there and available", async () => {
  const withGone: SavedOutfit = { ...NEWEST, garmentIds: [...NEWEST.garmentIds, BAG, '00000000-0000-4000-8000-0000000000ff'] };
  mockedList.mockResolvedValue([withGone, OLDER]);
  await openSaved();

  await fireEvent.press(within(card('o-2')).getByRole('button', { name: "I'll wear it" }));

  expect(mockedLogWear).toHaveBeenCalledWith(expect.objectContaining({ garmentIds: NEWEST.garmentIds }));
});

test("an outfit left incomplete by an unavailable piece can't be worn, and says why", async () => {
  mockCloset.garments = CLOSET.map((g) => (g.id === SNEAKERS ? { ...g, status: 'laundry' } : g));
  await openSaved();

  expect(within(card('o-2')).getByRole('button', { name: "I'll wear it" })).toBeDisabled();
  expect(within(card('o-2')).getByText("Some pieces aren't available")).toBeOnTheScreen();
});

test('Delete asks first; Cancel keeps it, Delete removes it', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  await openSaved();

  await fireEvent.press(within(card('o-1')).getByRole('button', { name: 'Delete' }));
  expect(alert).toHaveBeenCalledWith('Delete this saved outfit?', expect.any(String), expect.any(Array));
  expect(mockedDelete).not.toHaveBeenCalled();

  const confirm = lastAlertButtons(alert).find((button) => button.text === 'Delete');
  await act(async () => {
    confirm?.onPress?.();
    await Promise.resolve();
  });

  expect(mockedDelete).toHaveBeenCalledWith('o-1');
  expect(screen.queryByTestId('saved-outfit-o-1')).toBeNull();
  expect(screen.getByTestId('saved-outfit-o-2')).toBeOnTheScreen();
  alert.mockRestore();
});

test('a failed delete keeps the outfit and says why', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  mockedDelete.mockResolvedValue({ ok: false, error: 'network' });
  await openSaved();

  await fireEvent.press(within(card('o-1')).getByRole('button', { name: 'Delete' }));
  await act(async () => {
    lastAlertButtons(alert)
      .find((button) => button.text === 'Delete')
      ?.onPress?.();
    await Promise.resolve();
  });

  expect(card('o-1')).toBeOnTheScreen();
  expect(within(card('o-1')).getByRole('alert')).toHaveTextContent("Couldn't delete this outfit. Check your internet and try again.");
  alert.mockRestore();
});

test('offline, the stored list shows with a note', async () => {
  storeSaved('user-1', [OLDER]);
  mockedList.mockRejectedValue(new Error('offline'));

  await render(<ClosetScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Saved' }));

  expect(await screen.findByTestId('saved-outfit-o-1')).toBeOnTheScreen();
  expect(screen.getByText('Offline: your saved outfits from your last visit.')).toBeOnTheScreen();
});

test('no saved outfits yet says how to save one', async () => {
  mockedList.mockResolvedValue([]);

  await render(<ClosetScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Saved' }));

  expect(await screen.findByText('No saved outfits yet. Save one from its rating.')).toBeOnTheScreen();
});

test('opening the Closet with segment=saved shows the Saved segment', async () => {
  const { useLocalSearchParams } = jest.requireMock<{ useLocalSearchParams: jest.Mock }>('expo-router');
  useLocalSearchParams.mockReturnValue({ segment: 'saved' });

  await render(<ClosetScreen />);

  expect(await screen.findByTestId('saved-outfit-o-2')).toBeOnTheScreen();
  expect(screen.getByRole('tab', { name: 'Saved' })).toBeSelected();
  expect(router.setParams).toHaveBeenCalledWith({ segment: undefined });
  useLocalSearchParams.mockReturnValue({});
});

describe('names and occasions', () => {
  const NAMED: SavedOutfit = { ...NEWEST, name: 'Friday dinner', occasion: 'going_out' };
  const OFFICE: SavedOutfit = { ...OLDER, id: 'o-3', savedAt: '2026-11-01T15:00:00Z', occasion: 'office' };

  test('a named outfit shows its name, when it was saved and its occasion', async () => {
    mockedList.mockResolvedValue([NAMED, OLDER]);
    await openSaved();

    expect(within(card('o-2')).getByRole('header', { name: 'Friday dinner' })).toBeOnTheScreen();
    expect(within(card('o-2')).getByText('Saved November 20 · Going out')).toBeOnTheScreen();
    expect(within(card('o-1')).getByRole('header', { name: 'Saved October 3' })).toBeOnTheScreen();
  });

  test('Rename edits the name and the occasion, trimmed, and the card shows them', async () => {
    mockedList.mockResolvedValue([NAMED, OLDER]);
    await openSaved();

    await fireEvent.press(within(card('o-2')).getByRole('button', { name: 'Rename Friday dinner' }));
    const sheet = screen.getByTestId('saved-edit');
    const field = within(sheet).getByLabelText('Name (optional)');
    expect(field.props.value).toBe('Friday dinner');
    expect(field.props.maxLength).toBe(40);
    expect(within(sheet).getByRole('radio', { name: 'Going out' })).toBeChecked();
    await fireEvent.changeText(field, '  Brunch  ');
    await fireEvent.press(within(sheet).getByRole('radio', { name: 'Home' }));
    await fireEvent.press(within(sheet).getByRole('button', { name: 'Save' }));

    expect(mockedRename).toHaveBeenCalledWith('o-2', { name: 'Brunch', occasion: 'home' });
    expect(await within(card('o-2')).findByRole('header', { name: 'Brunch' })).toBeOnTheScreen();
    expect(screen.queryByTestId('saved-edit')).toBeNull();
    expect(readStoredSaved('user-1')?.[0]).toEqual(expect.objectContaining({ name: 'Brunch', occasion: 'home' }));
  });

  test('a cleared name goes back to the saved date', async () => {
    mockedList.mockResolvedValue([NAMED, OLDER]);
    await openSaved();

    await fireEvent.press(within(card('o-2')).getByRole('button', { name: 'Rename Friday dinner' }));
    await fireEvent.changeText(within(screen.getByTestId('saved-edit')).getByLabelText('Name (optional)'), '   ');
    await fireEvent.press(within(screen.getByTestId('saved-edit')).getByRole('button', { name: 'Save' }));

    expect(mockedRename).toHaveBeenCalledWith('o-2', { name: null, occasion: 'going_out' });
    expect(await within(card('o-2')).findByRole('header', { name: 'Saved November 20' })).toBeOnTheScreen();
  });

  test('a failed rename says why and keeps the sheet open', async () => {
    mockedRename.mockResolvedValue({ ok: false, error: 'network' });
    await openSaved();

    await fireEvent.press(within(card('o-2')).getByRole('button', { name: 'Rename Saved November 20' }));
    await fireEvent.press(within(screen.getByTestId('saved-edit')).getByRole('button', { name: 'Save' }));

    expect(await within(screen.getByTestId('saved-edit')).findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
    expect(within(card('o-2')).getByRole('header', { name: 'Saved November 20' })).toBeOnTheScreen();
  });

  test('the occasion chips list the occasions there are, and filter by one', async () => {
    mockedList.mockResolvedValue([NAMED, OLDER, OFFICE]);
    await openSaved();

    const filter = screen.getByTestId('saved-filter');
    expect(filter.props.accessibilityLabel).toBe('Filter by occasion');
    expect(within(filter).getAllByRole('radio').map((chip) => chip.props.accessibilityLabel as string)).toEqual(['Office', 'Going out']);
    await fireEvent.press(within(filter).getByRole('radio', { name: 'Office' }));
    expect(screen.getAllByTestId(/^saved-outfit-/).map((c) => c.props.testID as string)).toEqual(['saved-outfit-o-3']);

    await fireEvent.press(within(filter).getByRole('radio', { name: 'Office' }));
    expect(screen.getAllByTestId(/^saved-outfit-/)).toHaveLength(3);
  });

  test('no chips while no saved outfit has an occasion', async () => {
    await openSaved();
    expect(screen.queryByTestId('saved-filter')).toBeNull();
  });

  test('a full read says only the newest are shown', async () => {
    mockedList.mockResolvedValue(Array.from({ length: 200 }, (_, index) => ({ ...OLDER, id: index === 0 ? 'o-2' : `o-x${String(index)}` })));
    await openSaved();
    expect(screen.getByText('Showing your newest 200 saved outfits.')).toBeOnTheScreen();
  });

  test('Edit in Build, Rate and "I\'ll wear it" carry the saved occasion', async () => {
    mockedList.mockResolvedValue([NAMED, OLDER]);
    await openSaved();

    await fireEvent.press(within(card('o-2')).getByRole('button', { name: 'Edit in Build' }));
    expect(router.navigate).toHaveBeenCalledWith({
      pathname: '/build',
      params: { ids: NAMED.garmentIds.join(','), occasion: 'going_out', saved: 'o-2', link: expect.any(String) as unknown },
    });
    await fireEvent.press(within(card('o-2')).getByRole('button', { name: 'Rate' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/rate', params: { ids: NAMED.garmentIds.join(','), occasion: 'going_out' } });
    await fireEvent.press(within(card('o-2')).getByRole('button', { name: "I'll wear it" }));
    expect(mockedLogWear).toHaveBeenCalledWith(expect.objectContaining({ occasion: 'going_out' }));
  });
});

describe("the polls entry, while the owner's polls flag is on", () => {
  const ON = { captchaSiteKey: null, appleWebSignIn: false, studioPhoto: false, tryOn: false, connector: false, household: false, polls: true };

  test('counts only saved outfits a poll can show: one whose pieces all left the closet doesn’t make two', async () => {
    jest.mocked(fetchPublicAppConfig).mockResolvedValue(ON);
    const gone: SavedOutfit = { id: 'o-9', savedAt: '2026-10-01T15:00:00Z', score: null, garmentIds: ['00000000-0000-4000-8000-0000000000ff'], name: null, occasion: null };
    mockedList.mockResolvedValue([NEWEST, gone]);
    await render(<ClosetScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Saved' }));
    expect(await screen.findByText('Save at least 2 outfits to ask.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Ask friends' })).toBeDisabled();
  });

  test('two usable saved outfits let the user ask', async () => {
    jest.mocked(fetchPublicAppConfig).mockResolvedValue(ON);
    await render(<ClosetScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Saved' }));
    expect(await screen.findByRole('button', { name: 'Ask friends' })).toBeEnabled();
  });
});
