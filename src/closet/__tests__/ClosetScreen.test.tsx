import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { HOUSEHOLD_OFF, mockHousehold } from '../../test/householdProviderMock';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { AccessibilityInfo, Alert } from 'react-native';

import ClosetScreen from '../../app/(tabs)/closet';
import { kvGet, kvRemove } from '../../lib/kv';
import { garment } from '../../test/garmentFixture';
import { closetSortKey } from '../closetSort';
import { firstOutfitNoteKey } from '../firstOutfitNote';
import { deleteGarments, updateGarments, type Garment } from '../garmentRepository';
import { canCropNatively } from '../photoEdit/nativeCrop';
import { usePendingPolling } from '../ClosetProvider';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/publicAppConfigMock.ts
jest.mock('../../lib/publicAppConfig', () => require('../../test/publicAppConfigMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`), not a module-scoped import
jest.mock('@shopify/flash-list', () => require('../../test/flashListMock'));
// The frame callback runs on Reanimated's UI runtime, which jest-expo doesn't provide; its logic is
// covered by the pure functions in frameStats.test.ts.
jest.mock('../../perf/useFrameStats', () => ({
  useFrameStats: () => ({
    stats: { frames: 0, dropped: 0, droppedRatio: 0, p95Ms: 0, medianMs: 0 },
    reset: () => undefined,
  }),
}));
// Route params, cleared by `setParams` as the real router does.
const mockParams: { current: Record<string, string | undefined> } = { current: {} };
jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    setParams: jest.fn((next: Record<string, string | undefined>) => {
      mockParams.current = { ...mockParams.current, ...next };
    }),
  },
  useIsFocused: jest.fn(() => true),
  useLocalSearchParams: () => mockParams.current,
}));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
}));
// The Stats segment's seams; its own suite is src/__tests__/closet-stats.test.tsx.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`), not a module-scoped import
jest.mock('react-native-reanimated', () => require('../../test/reanimatedMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../../outfits/aiClient', () => require('../../test/outfitClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../../stats/wearsRepository', () => require('../../test/statsClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/challengeClientsMock.ts
jest.mock('../../challenges/challengeRepository', () => require('../../test/challengeClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/savedClientsMock.ts
jest.mock('../../outfits/savedOutfits', () => require('../../test/savedClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/outfitClientsMock.ts
jest.mock('../../outfits/outfitRepository', () => require('../../test/outfitClientsMock'));
// The Diary segment reads the signed-in user (its deletes clear Today's worn record).
jest.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
const mockNetwork: { current: { isConnected?: boolean; isInternetReachable?: boolean } } = { current: {} };
jest.mock('expo-network', () => ({ useNetworkState: () => mockNetwork.current }));
// The device's text size (iOS Dynamic Type, Android font scale).
const mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));
jest.mock('../garmentRepository', () => ({ updateGarment: jest.fn(), updateGarments: jest.fn(), deleteGarments: jest.fn() }));
jest.mock('../photoEdit/nativeCrop', () => ({ canCropNatively: jest.fn(() => true) }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/householdProviderMock.tsx
jest.mock('../../household/HouseholdProvider', () => require('../../test/householdProviderMock'));

type ClosetState = {
  garments: Garment[];
  thumbUrls: Map<string, string>;
  status: 'loading' | 'ready' | 'offline';
};
type QueueState = { pending: number; failed: number };

const mockCloset: { current: ClosetState } = {
  current: { garments: [], thumbUrls: new Map(), status: 'ready' },
};
const mockQueue: { current: QueueState } = { current: { pending: 0, failed: 0 } };
const mockQueueActions = {
  enqueue: jest.fn(),
  enqueueReplacement: jest.fn(),
  retryFailed: jest.fn(),
  discardFailed: jest.fn(),
};

const mockPatchLocal = jest.fn();
const mockRemoveManyLocal = jest.fn();
jest.mock('../ClosetProvider', () => ({
  useCloset: () => ({
    ...mockCloset.current,
    refresh: () => Promise.resolve(),
    replaceLocal: () => undefined,
    removeLocal: () => undefined,
    patchLocal: mockPatchLocal,
    removeManyLocal: mockRemoveManyLocal,
  }),
  usePendingPolling: jest.fn(),
}));
jest.mock('../UploadQueueProvider', () => ({
  useUploadQueue: () => ({ ...mockQueue.current, ...mockQueueActions }),
}));

const originalUrl = process.env.EXPO_PUBLIC_PERF_FIXTURES_URL;

function setFixturesUrl(value: string | undefined): void {
  if (value === undefined) {
    delete process.env.EXPO_PUBLIC_PERF_FIXTURES_URL;
  } else {
    process.env.EXPO_PUBLIC_PERF_FIXTURES_URL = value;
  }
}

const reviewedAt = '2026-11-08T12:05:00.000Z';

/** Reviewed garments by category, so no review banner unless a test asks for one. */
function closetOf(categories: readonly NonNullable<Garment['category']>[]): Garment[] {
  return categories.map((category, index) =>
    garment({ id: `g-${String(index)}`, category, extraction_status: 'done', reviewed_at: reviewedAt }),
  );
}

const HOME = {
  id: 'h-1',
  name: 'Home',
  role: 'owner' as const,
  members: [
    { userId: 'user-1', displayName: 'Ana', role: 'owner' as const, joinedAt: '2026-12-01T10:00:00Z' },
    { userId: 'bea', displayName: 'Bea', role: 'member' as const, joinedAt: '2026-12-02T10:00:00Z' },
  ],
};

const SEVEN: readonly NonNullable<Garment['category']>[] = [
  't_shirt',
  'blouse',
  'sweater',
  'jeans',
  'skirt',
  'sneakers',
  'heels',
];

function setCloset(garments: Garment[], status: ClosetState['status'] = 'ready'): void {
  mockCloset.current = { garments, thumbUrls: new Map(), status };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockHousehold.current = HOUSEHOLD_OFF;
  setFixturesUrl(undefined);
  setCloset([]);
  mockQueue.current = { pending: 0, failed: 0 };
  mockNetwork.current = {};
  kvRemove(firstOutfitNoteKey('user-1'));
  kvRemove(closetSortKey('user-1'));
  kvRemove('laundryNote.user-1');
  mockParams.current = {};
  mockWindow.fontScale = 1;
});

const cellIds = (): string[] => screen.getAllByTestId(/^grid-cell-/).map((cell) => String(cell.props.testID).slice('grid-cell-'.length));

afterEach(() => {
  setFixturesUrl(originalUrl);
});

type HostNode = { type: unknown; parent: HostNode | null };

function scrollViewAncestors(node: HostNode): number {
  let count = 0;
  for (let current = node.parent; current !== null; current = current.parent) {
    if (current.type === 'RCTScrollView') {
      count += 1;
    }
  }
  return count;
}

describe('fixture mode', () => {
  test('the grid owns scrolling, with the title as its header', async () => {
    setFixturesUrl('http://127.0.0.1:8787');
    await render(<ClosetScreen />);

    const list = screen.getByTestId('flash-list');
    // A vertical ScrollView around FlashList stretches it to full height and disables recycling.
    expect(scrollViewAncestors(list as unknown as HostNode)).toBe(0);
    expect(screen.getByRole('header', { name: 'Your closet' })).toBeOnTheScreen();
    expect(scrollViewAncestors(screen.getByRole('header') as unknown as HostNode)).toBe(1);
    expect(screen.getByTestId('perf-hud')).toBeOnTheScreen();
  });

  test('shows the closet CTA from mockup 02, disabled', async () => {
    setFixturesUrl('http://127.0.0.1:8787');
    await render(<ClosetScreen />);

    expect(screen.getByRole('button', { name: 'Add from…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Take photos' })).toBeDisabled();
  });
});

describe('real mode', () => {
  test.each([
    ['unset', undefined],
    ['empty', ''],
  ])('fixtures URL %s: an empty closet shows the first-outfit goal and the empty state, no HUD', async (_, value) => {
    setFixturesUrl(value);
    await render(<ClosetScreen />);

    expect(screen.getByRole('header', { name: 'Your closet' })).toBeOnTheScreen();
    expect(screen.getByText('Your first outfit')).toBeOnTheScreen();
    expect(screen.getByText('Take photos of a top, a bottom and shoes to start.')).toBeOnTheScreen();
    expect(screen.queryByText(/10 favorites/)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('perf-hud')).not.toBeOnTheScreen();
    expect(screen.queryByRole('radio')).not.toBeOnTheScreen();
  });

  test('with 7 garments, a first outfit exists: no goal card, and the chips count all and each slot', async () => {
    setCloset(closetOf(SEVEN));
    await render(<ClosetScreen />);

    expect(screen.queryByText('Your first outfit')).not.toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'All 7' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Tops 3' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Bottoms 2' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Shoes 2' })).toBeOnTheScreen();
    expect(screen.queryByRole('radio', { name: /Outerwear/ })).not.toBeOnTheScreen();
    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(7);
  });

  test('picking a slot chip filters the grid, and "All" brings everything back', async () => {
    setCloset(closetOf(SEVEN));
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('radio', { name: 'Bottoms 2' }));
    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(2);
    expect(screen.getByRole('radio', { name: 'Bottoms 2' })).toBeChecked();

    await fireEvent.press(screen.getByRole('radio', { name: 'All 7' }));
    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(7);
  });

  test('a category chip row appears under the slot chips and filters the grid', async () => {
    setCloset(closetOf(SEVEN));
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('radio', { name: 'Tops 3' }));
    const categories = screen.getByLabelText('Filter by category');
    expect(within(categories).getAllByRole('radio').map((chip) => chip.props.accessibilityLabel as string)).toEqual([
      'All',
      'T-shirt',
      'Blouse',
      'Sweater',
    ]);

    await fireEvent.press(within(categories).getByRole('radio', { name: 'Blouse' }));
    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(1);
    expect(screen.getByTestId('grid-cell-g-1')).toBeOnTheScreen();
  });

  test('changing the slot resets the category', async () => {
    setCloset(closetOf(SEVEN));
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('radio', { name: 'Tops 3' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Blouse' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Bottoms 2' }));

    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(2);
    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked();
  });

  test('a category that empties falls back to all', async () => {
    setCloset(closetOf(SEVEN));
    const view = await render(<ClosetScreen />);
    await fireEvent.press(screen.getByRole('radio', { name: 'Tops 3' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Blouse' }));

    setCloset(closetOf(SEVEN).filter((g) => g.category !== 'blouse'));
    await view.rerender(<ClosetScreen />);

    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(2);
    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked();
  });

  test('while the closet loads, a labeled spinner shows instead of the empty state', async () => {
    setCloset([], 'loading');
    await render(<ClosetScreen />);

    expect(screen.getByLabelText('Loading your closet')).toBeOnTheScreen();
    expect(screen.queryByText('0/10')).toBeNull();
  });

  describe("Today's links into the closet", () => {
    test('?slot=shoes opens Items on the Shoes chip and clears the param', async () => {
      setCloset(closetOf(SEVEN));
      mockParams.current = { slot: 'shoes' };
      await render(<ClosetScreen />);

      expect(screen.getByRole('radio', { name: 'Shoes 2' })).toBeChecked();
      expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(2);
      expect(router.setParams).toHaveBeenCalledWith({ slot: undefined, show: undefined });
      // The chips work again once the request is applied.
      await fireEvent.press(screen.getByRole('radio', { name: 'All 7' }));
      expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(7);
    });

    test('?slot= clears a category picked before: "See your tops" shows every top', async () => {
      setCloset(closetOf(SEVEN));
      const view = await render(<ClosetScreen />);
      await fireEvent.press(screen.getByRole('radio', { name: 'Tops 3' }));
      await fireEvent.press(screen.getByRole('radio', { name: 'Blouse' }));
      expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(1);

      mockParams.current = { slot: 'top' };
      await view.rerender(<ClosetScreen />);

      expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(3);
      expect(within(screen.getByLabelText('Filter by category')).getByRole('radio', { name: 'All' })).toBeChecked();
    });

    test('?show=excluded clears a category picked before', async () => {
      setCloset(closetOf(SEVEN).map((g) => (g.category === 'blouse' || g.category === 't_shirt' ? { ...g, suggest: false } : g)));
      const view = await render(<ClosetScreen />);
      await fireEvent.press(screen.getByRole('radio', { name: 'Tops 3' }));
      await fireEvent.press(screen.getByRole('radio', { name: 'Sweater' }));

      mockParams.current = { show: 'excluded' };
      await view.rerender(<ClosetScreen />);

      expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(2);
    });

    test('?slot= from another segment switches to Items', async () => {
      setCloset(closetOf(SEVEN));
      const view = await render(<ClosetScreen />);
      await fireEvent.press(screen.getByRole('tab', { name: 'Stats' }));

      mockParams.current = { slot: 'bottom' };
      await view.rerender(<ClosetScreen />);

      expect(screen.getByRole('radio', { name: 'Bottoms 2' })).toBeChecked();
    });

    test('?show=excluded lists only the pieces out of suggestions, under a chip that clears it', async () => {
      setCloset(closetOf(SEVEN).map((g) => (g.category === 'sneakers' || g.category === 'blouse' ? { ...g, suggest: false } : g)));
      mockParams.current = { show: 'excluded' };
      await render(<ClosetScreen />);

      expect(screen.getAllByTestId(/^grid-cell-/).map((cell) => cell.props.testID as string)).toEqual([
        'grid-cell-g-1',
        'grid-cell-g-5',
      ]);
      expect(screen.getByText('Out of suggestions')).toBeOnTheScreen();
      expect(router.setParams).toHaveBeenCalledWith({ slot: undefined, show: undefined });

      await fireEvent.press(screen.getByRole('button', { name: 'Clear the "Out of suggestions" filter' }));
      expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(7);
      expect(screen.queryByText('Out of suggestions')).not.toBeOnTheScreen();
    });

    test('an unknown slot is ignored', async () => {
      setCloset(closetOf(SEVEN));
      mockParams.current = { slot: 'pockets' };
      await render(<ClosetScreen />);

      expect(screen.getByRole('radio', { name: 'All 7' })).toBeChecked();
    });
  });

  describe('the first-outfit note', () => {
    const NOTE = 'Your first outfit is ready. See it on Today.';

    test('when the goal card goes, a note points to Today; tapping it opens Today once', async () => {
      setCloset(closetOf(['t_shirt', 'jeans']));
      const view = await render(<ClosetScreen />);
      expect(screen.getByText('Your first outfit')).toBeOnTheScreen();
      expect(screen.queryByText(NOTE)).not.toBeOnTheScreen();

      setCloset(closetOf(['t_shirt', 'jeans', 'sneakers']));
      await view.rerender(<ClosetScreen />);
      expect(screen.queryByText('Your first outfit')).not.toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('link', { name: NOTE }));
      expect(router.push).toHaveBeenCalledWith('/');
      expect(screen.queryByText(NOTE)).not.toBeOnTheScreen();

      await view.rerender(<ClosetScreen />);
      expect(screen.queryByText(NOTE)).not.toBeOnTheScreen();
      expect(kvGet(firstOutfitNoteKey('user-1'))).toBe('done');
    });

    test('its dismiss hides it for good without leaving the closet', async () => {
      setCloset(closetOf(['dress']));
      const view = await render(<ClosetScreen />);
      setCloset(closetOf(['dress', 'heels']));
      await view.rerender(<ClosetScreen />);

      await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
      expect(screen.queryByText(NOTE)).not.toBeOnTheScreen();
      expect(router.push).not.toHaveBeenCalled();
      expect(kvGet(firstOutfitNoteKey('user-1'))).toBe('done');
    });

    test('a closet that already makes an outfit opts the account out for good', async () => {
      setCloset(closetOf(SEVEN));
      const view = await render(<ClosetScreen />);

      expect(screen.queryByText(NOTE)).not.toBeOnTheScreen();
      expect(kvGet(firstOutfitNoteKey('user-1'))).toBe('done');
      // Even if a garment goes and comes back later, an existing closet never gets the note.
      setCloset(closetOf(['t_shirt', 'jeans']));
      await view.rerender(<ClosetScreen />);
      setCloset(closetOf(SEVEN));
      await view.rerender(<ClosetScreen />);
      expect(screen.queryByText(NOTE)).not.toBeOnTheScreen();
    });

    test('a closet still loading records nothing until its first read', async () => {
      setCloset([], 'loading');
      const view = await render(<ClosetScreen />);
      expect(kvGet(firstOutfitNoteKey('user-1'))).toBeNull();

      setCloset(closetOf(SEVEN));
      await view.rerender(<ClosetScreen />);
      expect(screen.queryByText(NOTE)).not.toBeOnTheScreen();
      expect(kvGet(firstOutfitNoteKey('user-1'))).toBe('done');
    });

    test('an offline closet with no saved copy is not an empty closet: no note once it loads', async () => {
      // The first read failed and there is no kv copy (e.g. a sign-out removed it).
      setCloset([], 'offline');
      const view = await render(<ClosetScreen />);
      expect(kvGet(firstOutfitNoteKey('user-1'))).toBeNull();

      setCloset(closetOf(SEVEN));
      await view.rerender(<ClosetScreen />);
      expect(screen.queryByText(NOTE)).not.toBeOnTheScreen();
    });
  });

  test('with 10 garments the goal card is gone', async () => {
    setCloset(closetOf([...SEVEN, 'coat', 'dress', 'hat']));
    await render(<ClosetScreen />);

    expect(screen.queryByText('Your 10 favorites')).not.toBeOnTheScreen();
    expect(screen.queryByText('10/10')).not.toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'All 10' })).toBeOnTheScreen();
  });

  test('3 pending uploads show the processing tile first', async () => {
    setCloset(closetOf(SEVEN));
    mockQueue.current = { pending: 3, failed: 0 };
    await render(<ClosetScreen />);

    expect(screen.getByText('Processing 3 photos…')).toBeOnTheScreen();
    expect(screen.getByTestId('grid-leading-tile')).toBeOnTheScreen();
  });

  test('offline, the pending tile says it is waiting for the internet, and says Processing again once back', async () => {
    setCloset(closetOf(SEVEN));
    mockQueue.current = { pending: 2, failed: 0 };
    mockNetwork.current = { isConnected: false, isInternetReachable: false };
    const view = await render(<ClosetScreen />);
    expect(screen.getByText('Waiting for internet · 2 photos')).toBeOnTheScreen();

    mockNetwork.current = { isConnected: true, isInternetReachable: true };
    await view.rerender(<ClosetScreen />);
    expect(screen.getByText('Processing 2 photos…')).toBeOnTheScreen();
  });

  test('failed uploads show a tile whose alert offers retry or discard', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockQueue.current = { pending: 0, failed: 2 };
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('button', { name: "2 photos didn't upload" }));

    expect(alert).toHaveBeenCalledTimes(1);
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    expect(buttons.map((button) => button.text)).toEqual(['Cancel', 'Discard', 'Try again']);
    buttons.find((button) => button.text === 'Try again')?.onPress?.();
    expect(mockQueueActions.retryFailed).toHaveBeenCalledTimes(1);
    buttons.find((button) => button.text === 'Discard')?.onPress?.();
    expect(mockQueueActions.discardFailed).toHaveBeenCalledTimes(1);
  });

  test('a review queue of 2 shows the banner, and tapping it opens review', async () => {
    setCloset([
      ...closetOf(SEVEN.slice(0, 3)),
      garment({ id: 'r-1', extraction_status: 'failed', created_at: '2026-11-08T11:00:00.000Z' }),
      garment({ id: 'r-2', extraction_status: 'done', category: 'jeans', created_at: '2026-11-08T11:01:00.000Z' }),
    ]);
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('button', { name: '2 garments to review' }));

    expect(router.push).toHaveBeenCalledWith('/review');
  });

  test('with garments in the laundry, "Laundry day" says how many and opens it', async () => {
    setCloset(closetOf(SEVEN).map((g) => (g.id === 'g-0' || g.id === 'g-3' ? { ...g, status: 'laundry' as const } : g)));
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Laundry day · 2 in the laundry' }));

    expect(router.push).toHaveBeenCalledWith('/laundry');
  });

  test('the first automatic laundry move explains itself in the closet too', async () => {
    setCloset(closetOf(SEVEN).map((g) => (g.id === 'g-0' ? { ...g, status: 'laundry' as const, laundry_wear_id: 'w-1' } : g)));
    await render(<ClosetScreen />);

    expect(screen.getByText(/^Worn enough to wash: T-shirt went to the laundry/)).toBeOnTheScreen();
  });

  test('no "Laundry day" when nothing is in the laundry', async () => {
    setCloset(closetOf(SEVEN));
    await render(<ClosetScreen />);

    expect(screen.queryByText(/Laundry day/)).not.toBeOnTheScreen();
  });

  test('no review banner when nothing awaits review', async () => {
    setCloset(closetOf(SEVEN));
    await render(<ClosetScreen />);

    expect(screen.queryByText(/to review/)).not.toBeOnTheScreen();
  });

  test('tapping a garment opens its detail', async () => {
    setCloset(closetOf(SEVEN));
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Jeans, never worn' }));

    expect(router.push).toHaveBeenCalledWith('/garment/g-3');
  });

  const SOURCES = new Map([
    ['gallery', 'Photos from your gallery. Up to 30 at once'],
    ['screenshot', 'A screenshot. Crop it to the piece'],
    ['link', "A store link. Paste a product page's link"],
    ['outfit', 'Several from one photo. A mirror or outfit photo, split into its pieces'],
  ] as const);

  /** "Add from…", then one of the sheet's sources. */
  async function addFrom(source: 'gallery' | 'screenshot' | 'link' | 'outfit'): Promise<void> {
    await fireEvent.press(screen.getByRole('button', { name: 'Add from…' }));
    await fireEvent.press(screen.getByRole('button', { name: SOURCES.get(source) ?? source }));
  }

  test('Add from… offers the gallery, a screenshot, a store link and several from one photo', async () => {
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Add from…' }));

    const sheet = screen.getByTestId('closet-add-sheet');
    expect(within(sheet).getByRole('header')).toHaveTextContent('Add to your closet');
    for (const name of SOURCES.values()) {
      expect(within(sheet).getByRole('button', { name })).toBeOnTheScreen();
    }
  });

  test('Several from one photo opens its screen and closes the sheet', async () => {
    await render(<ClosetScreen />);

    await addFrom('outfit');

    expect(router.push).toHaveBeenCalledWith('/find-garments');
    expect(screen.queryByTestId('closet-add-sheet')).not.toBeOnTheScreen();
  });

  test('a build without the native crop doesn’t offer several from one photo', async () => {
    jest.mocked(canCropNatively).mockReturnValueOnce(false);
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Add from…' }));

    expect(screen.queryByRole('button', { name: SOURCES.get('outfit') ?? 'outfit' })).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: SOURCES.get('link') ?? 'link' })).toBeOnTheScreen();
  });

  test('A store link opens the link screen', async () => {
    await render(<ClosetScreen />);

    await addFrom('link');

    expect(router.push).toHaveBeenCalledWith('/add-link');
    expect(screen.queryByTestId('closet-add-sheet')).not.toBeOnTheScreen();
  });

  test('A screenshot picks one photo with the crop step and enqueues it', async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///shot.png' }] as ImagePicker.ImagePickerAsset[],
    });
    await render(<ClosetScreen />);

    await addFrom('screenshot');

    await waitFor(() => {
      expect(mockQueueActions.enqueue).toHaveBeenCalledWith(['file:///shot.png'], null);
    });
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith({ mediaTypes: ['images'], allowsEditing: true, quality: 1 });
  });

  test('a canceled screenshot enqueues nothing', async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: true, assets: null });
    await render(<ClosetScreen />);

    await addFrom('screenshot');

    await waitFor(() => {
      expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockQueueActions.enqueue).not.toHaveBeenCalled();
  });

  test('Gallery opens a multi-select picker of up to 30 photos and enqueues the picks', async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///a.jpg' }, { uri: 'file:///b.heic' }] as ImagePicker.ImagePickerAsset[],
    });
    await render(<ClosetScreen />);

    await addFrom('gallery');

    await waitFor(() => {
      expect(mockQueueActions.enqueue).toHaveBeenCalledWith(['file:///a.jpg', 'file:///b.heic']);
    });
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 30,
      quality: 1,
    });
  });

  test('a cancelled picker enqueues nothing', async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: true, assets: null });
    await render(<ClosetScreen />);

    await addFrom('gallery');

    await waitFor(() => {
      expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockQueueActions.enqueue).not.toHaveBeenCalled();
  });

  test('a gallery picker failure shows the picker error', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockRejectedValue(new Error('no photo access'));
    await render(<ClosetScreen />);

    await addFrom('gallery');

    await waitFor(() => {
      expect(alert).toHaveBeenCalledWith("Couldn't open your photos. Try again.");
    });
    expect(mockQueueActions.enqueue).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  test('Take photos opens the camera', async () => {
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Take photos' }));

    expect(router.push).toHaveBeenCalledWith('/camera');
  });

  test('polls pending extractions while focused', async () => {
    await render(<ClosetScreen />);

    expect(usePendingPolling).toHaveBeenLastCalledWith(true);
  });

  describe('search and sort', () => {
    test('typing in the search filters the grid, and the chips count what it leaves', async () => {
      setCloset(closetOf(SEVEN));
      await render(<ClosetScreen />);

      await fireEvent.changeText(screen.getByLabelText('Search your closet'), 'blouse');

      expect(cellIds()).toEqual(['g-1']);
      expect(screen.getByRole('radio', { name: 'All 1' })).toBeChecked();
      expect(screen.queryByRole('radio', { name: /Bottoms/ })).not.toBeOnTheScreen();
    });

    test('a search with no match says so, and its clear button brings everything back', async () => {
      setCloset(closetOf(SEVEN));
      await render(<ClosetScreen />);

      await fireEvent.changeText(screen.getByLabelText('Search your closet'), 'tuxedo');
      expect(screen.getByText('Nothing in your closet matches "tuxedo".')).toBeOnTheScreen();
      expect(screen.queryByTestId(/^grid-cell-/)).not.toBeOnTheScreen();

      await fireEvent.press(screen.getByRole('button', { name: 'Clear the search' }));
      expect(cellIds()).toHaveLength(7);
    });

    test('the sort sheet reorders the grid, and the choice is kept for the next visit', async () => {
      setCloset(closetOf(SEVEN).map((g, index) => ({ ...g, wear_count: index === 4 ? 9 : index })));
      const view = await render(<ClosetScreen />);
      expect(cellIds()).toEqual(['g-0', 'g-1', 'g-2', 'g-3', 'g-4', 'g-5', 'g-6']);

      await fireEvent.press(screen.getByRole('button', { name: 'Sort: Newest' }));
      await fireEvent.press(screen.getByRole('radio', { name: 'Most worn' }));

      expect(cellIds()).toEqual(['g-4', 'g-6', 'g-5', 'g-3', 'g-2', 'g-1', 'g-0']);
      expect(screen.getByRole('button', { name: 'Sort: Most worn' })).toBeOnTheScreen();
      expect(kvGet(closetSortKey('user-1'))).toBe('mostWorn');

      await view.unmount();
      await render(<ClosetScreen />);
      expect(cellIds()[0]).toBe('g-4');
    });
  });

  describe('selecting and acting on many', () => {
    const mockedUpdate = jest.mocked(updateGarments);
    const mockedDelete = jest.mocked(deleteGarments);

    async function select(...names: string[]): Promise<void> {
      const [first, ...rest] = names;
      if (first === undefined) return;
      await fireEvent(screen.getByRole('button', { name: first }), 'longPress');
      for (const name of rest) await fireEvent.press(screen.getByRole('button', { name }));
    }

    async function chooseAction(label: string): Promise<void> {
      await fireEvent.press(screen.getByRole('button', { name: 'Actions' }));
      await fireEvent.press(screen.getByRole('button', { name: label }));
    }

    test('a long press starts selecting with that garment, and a tap then toggles instead of opening it', async () => {
      setCloset(closetOf(SEVEN));
      await render(<ClosetScreen />);

      await select('Jeans, never worn');
      expect(screen.getByText('1 selected')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Jeans, never worn' })).toBeSelected();

      await fireEvent.press(screen.getByRole('button', { name: 'Skirt, never worn' }));
      expect(screen.getByText('2 selected')).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Jeans, never worn' }));
      expect(screen.getByText('1 selected')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Jeans, never worn' })).not.toBeSelected();
      expect(router.push).not.toHaveBeenCalled();
    });

    test('"Select" starts selecting without a long press, and Cancel leaves it', async () => {
      setCloset(closetOf(SEVEN));
      await render(<ClosetScreen />);

      await fireEvent.press(screen.getByRole('button', { name: 'Select' }));
      expect(screen.getByText('0 selected')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Actions' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Jeans, never worn' })).not.toBeSelected();

      await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByText(/selected$/)).not.toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Take photos' })).toBeOnTheScreen();
    });

    test('Cancel stays reachable when the closet empties while selecting', async () => {
      setCloset(closetOf(SEVEN));
      const view = await render(<ClosetScreen />);
      await fireEvent.press(screen.getByRole('button', { name: 'Select' }));

      setCloset([]);
      await view.rerender(<ClosetScreen />);
      await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.getByRole('button', { name: 'Take photos' })).toBeOnTheScreen();
    });

    test('the tools and selection rows wrap at the default text size', async () => {
      setCloset(closetOf(SEVEN));
      await render(<ClosetScreen />);
      expect(screen.getByTestId('closet-tools')).toHaveStyle({ flexDirection: 'row', flexWrap: 'wrap' });

      await fireEvent.press(screen.getByRole('button', { name: 'Select' }));
      expect(screen.getByTestId('closet-selection-bar')).toHaveStyle({ flexDirection: 'row', flexWrap: 'wrap' });
    });

    test('at a large text size the tools and selection rows stack, and Cancel stays reachable', async () => {
      mockWindow.fontScale = 3.1;
      setCloset(closetOf(SEVEN));
      await render(<ClosetScreen />);
      expect(screen.getByTestId('closet-tools')).toHaveStyle({ flexDirection: 'column' });

      await fireEvent.press(screen.getByRole('button', { name: 'Select' }));
      expect(screen.getByTestId('closet-selection-bar')).toHaveStyle({ flexDirection: 'column' });
      await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.getByRole('button', { name: 'Select' })).toBeOnTheScreen();
    });

    test('"Select all" picks only the garments the filters leave', async () => {
      setCloset(closetOf(SEVEN));
      await render(<ClosetScreen />);

      await fireEvent.press(screen.getByRole('radio', { name: 'Tops 3' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Select' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Select all' }));

      expect(screen.getByText('3 selected')).toBeOnTheScreen();
      mockedUpdate.mockResolvedValue({ done: ['g-0', 'g-1', 'g-2'], failed: [], error: null });
      await chooseAction('Mark as in the laundry');
      expect(mockedUpdate).toHaveBeenCalledWith(['g-0', 'g-1', 'g-2'], { status: 'laundry' });
    });

    test('marking them in the laundry is one request, patched locally, then selecting ends', async () => {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
      setCloset(closetOf(SEVEN));
      mockedUpdate.mockResolvedValue({ done: ['g-3', 'g-4'], failed: [], error: null });
      await render(<ClosetScreen />);

      await select('Jeans, never worn', 'Skirt, never worn');
      await chooseAction('Mark as in the laundry');

      await waitFor(() => {
        expect(screen.queryByText(/selected$/)).not.toBeOnTheScreen();
      });
      expect(mockedUpdate).toHaveBeenCalledTimes(1);
      expect(mockedUpdate).toHaveBeenCalledWith(['g-3', 'g-4'], { status: 'laundry' });
      expect(mockPatchLocal).toHaveBeenCalledWith(['g-3', 'g-4'], { status: 'laundry' });
      expect(announce).toHaveBeenCalledWith('2 garments updated.');
    });

    test.each([
      ['Mark as available', { status: 'available' }],
      ['Mark as lent out', { status: 'lent' }],
      ['Take out of suggestions', { suggest: false }],
      ['Use in suggestions', { suggest: true }],
    ])('"%s" sends %j', async (label, patch) => {
      setCloset(closetOf(SEVEN));
      mockedUpdate.mockResolvedValue({ done: ['g-3'], failed: [], error: null });
      await render(<ClosetScreen />);

      await select('Jeans, never worn');
      await chooseAction(label);

      await waitFor(() => {
        expect(mockedUpdate).toHaveBeenCalledWith(['g-3'], patch);
      });
    });

    describe('in a household', () => {
      beforeEach(() => {
        mockHousehold.current = { ...HOUSEHOLD_OFF, enabled: true, household: HOME };
      });

      test('"Stop sharing" sends {"visibility":"private"}', async () => {
        setCloset(closetOf(SEVEN));
        mockedUpdate.mockResolvedValue({ done: ['g-3'], failed: [], error: null });
        await render(<ClosetScreen />);

        await select('Jeans, never worn');
        await chooseAction('Stop sharing');

        await waitFor(() => {
          expect(mockedUpdate).toHaveBeenCalledWith(['g-3'], { visibility: 'private' });
        });
      });

      test('"Share with household" first says members see notes and price, then sends {"visibility":"household"}', async () => {
        setCloset(closetOf(SEVEN));
        mockedUpdate.mockResolvedValue({ done: ['g-3'], failed: [], error: null });
        await render(<ClosetScreen />);

        await select('Jeans, never worn');
        await chooseAction('Share with household');
        expect(screen.getByText('Share with your household?')).toBeOnTheScreen();
        expect(
          screen.getByText('Your household sees these pieces, their photos and details, notes and price included, and can borrow them.'),
        ).toBeOnTheScreen();
        expect(mockedUpdate).not.toHaveBeenCalled();

        await fireEvent.press(screen.getByRole('button', { name: 'Share with household' }));
        await waitFor(() => {
          expect(mockedUpdate).toHaveBeenCalledWith(['g-3'], { visibility: 'household' });
        });
      });

      test('a piece a member borrowed says who has it', async () => {
        setCloset([garment({ id: 'g-0', category: 'jeans', extraction_status: 'done', reviewed_at: reviewedAt, status: 'lent', lent_to: 'bea' })]);
        await render(<ClosetScreen />);
        expect(screen.getByRole('button', { name: 'Jeans, With Bea, never worn' })).toBeOnTheScreen();
      });
    });

    test('outside a household the sharing actions aren’t offered', async () => {
      setCloset(closetOf(SEVEN));
      await render(<ClosetScreen />);
      await select('Jeans, never worn');
      await fireEvent.press(screen.getByRole('button', { name: 'Actions' }));
      expect(screen.queryByRole('button', { name: 'Share with household' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Stop sharing' })).toBeNull();
    });

    test('a partial failure says how many failed and keeps those selected', async () => {
      setCloset(closetOf(SEVEN));
      mockedUpdate.mockResolvedValue({ done: ['g-3'], failed: ['g-4'], error: 'unknown' });
      await render(<ClosetScreen />);

      await select('Jeans, never worn', 'Skirt, never worn');
      await chooseAction('Mark as lent out');

      expect(await screen.findByText("1 of 2 couldn't be saved. Try again.")).toBeOnTheScreen();
      expect(screen.getByText('1 selected')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Skirt, never worn' })).toBeSelected();
      expect(mockPatchLocal).toHaveBeenCalledWith(['g-3'], { status: 'lent' });
    });

    test('offline, the network message shows and the selection stays', async () => {
      setCloset(closetOf(SEVEN));
      mockedUpdate.mockResolvedValue({ done: [], failed: ['g-3', 'g-4'], error: 'network' });
      await render(<ClosetScreen />);

      await select('Jeans, never worn', 'Skirt, never worn');
      await chooseAction('Mark as in the laundry');

      expect(await screen.findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
      expect(screen.getByText('2 selected')).toBeOnTheScreen();
      expect(mockPatchLocal).not.toHaveBeenCalled();
    });

    test("Donate asks first, and Undo puts back each garment's own status", async () => {
      setCloset(closetOf(SEVEN).map((g) => (g.id === 'g-3' ? { ...g, status: 'lent' as const } : g)));
      mockedUpdate.mockImplementation((ids) => Promise.resolve({ done: [...ids], failed: [], error: null }));
      await render(<ClosetScreen />);

      await select('Jeans, Lent out, never worn', 'Skirt, never worn');
      await chooseAction('Donate');
      // The sheet asks in place: an alert raised while a modal closes can be lost on iOS.
      expect(screen.getByText('Donate 2 garments?')).toBeOnTheScreen();
      expect(mockedUpdate).not.toHaveBeenCalled();
      const before = Date.now();
      await fireEvent.press(screen.getByRole('button', { name: 'Donate' }));

      await waitFor(() => {
        expect(mockedUpdate).toHaveBeenCalledWith(['g-3', 'g-4'], { status: 'donated' });
      });
      // With the day they left, which the recap reads before the server's rows arrive.
      const [ids, patch] = mockPatchLocal.mock.calls[0] as [string[], Partial<Garment>];
      expect([ids, patch.status]).toEqual([['g-3', 'g-4'], 'donated']);
      expect(Date.parse(patch.updated_at ?? '')).toBeGreaterThanOrEqual(before);
      await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));

      await waitFor(() => {
        expect(mockedUpdate).toHaveBeenCalledWith(['g-3'], { status: 'lent' });
      });
      expect(mockedUpdate).toHaveBeenCalledWith(['g-4'], { status: 'available' });
      expect(mockPatchLocal).toHaveBeenCalledWith(['g-3'], { status: 'lent' });
    });

    test('Cancel on the question changes nothing', async () => {
      setCloset(closetOf(SEVEN));
      await render(<ClosetScreen />);

      await select('Jeans, never worn');
      await chooseAction('Delete');
      await fireEvent.press(within(screen.getByTestId('closet-bulk-sheet')).getByRole('button', { name: 'Cancel' }));

      expect(mockedDelete).not.toHaveBeenCalled();
      expect(screen.getByText('1 selected')).toBeOnTheScreen();
    });

    test('Delete asks first, then deletes through the shared path, photos included', async () => {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
      setCloset(closetOf(SEVEN));
      mockedDelete.mockResolvedValue({ done: ['g-3', 'g-4'], failed: [], error: null });
      await render(<ClosetScreen />);

      await select('Jeans, never worn', 'Skirt, never worn');
      await chooseAction('Delete');
      expect(screen.getByText('Delete 2 garments?')).toBeOnTheScreen();
      expect(screen.getByText("Their photos are deleted too. This can't be undone.")).toBeOnTheScreen();
      // The sheet's title changed in place, which a screen reader wouldn't otherwise say.
      expect(announce).toHaveBeenCalledWith('Delete 2 garments?');
      await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));

      await waitFor(() => {
        expect(mockedDelete).toHaveBeenCalledWith('user-1', ['g-3', 'g-4']);
      });
      expect(mockRemoveManyLocal).toHaveBeenCalledWith(['g-3', 'g-4']);
    });

    test('a delete that partly fails says how many', async () => {
      setCloset(closetOf(SEVEN));
      mockedDelete.mockResolvedValue({ done: ['g-3'], failed: ['g-4'], error: 'network' });
      await render(<ClosetScreen />);

      await select('Jeans, never worn', 'Skirt, never worn');
      await chooseAction('Delete');
      await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));

      expect(await screen.findByText("1 of 2 couldn't be deleted. Try again.")).toBeOnTheScreen();
      expect(mockRemoveManyLocal).toHaveBeenCalledWith(['g-3']);
    });
  });

  test('offline shows a note above the saved closet', async () => {
    setCloset(closetOf(SEVEN), 'offline');
    await render(<ClosetScreen />);

    expect(screen.getByText("You're offline. Showing your saved closet.")).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(7);
  });
});
