import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import ClosetScreen from '../../app/(tabs)/closet';
import { kvGet, kvRemove } from '../../lib/kv';
import { garment } from '../../test/garmentFixture';
import { firstOutfitNoteKey } from '../firstOutfitNote';
import type { Garment } from '../garmentRepository';
import { usePendingPolling } from '../ClosetProvider';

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
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/savedClientsMock.ts
jest.mock('../../outfits/savedOutfits', () => require('../../test/savedClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/outfitClientsMock.ts
jest.mock('../../outfits/outfitRepository', () => require('../../test/outfitClientsMock'));
// The Diary segment reads the signed-in user (its deletes clear Today's worn record).
jest.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
const mockNetwork: { current: { isConnected?: boolean; isInternetReachable?: boolean } } = { current: {} };
jest.mock('expo-network', () => ({ useNetworkState: () => mockNetwork.current }));
jest.mock('../garmentRepository', () => ({ updateGarment: jest.fn() }));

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

jest.mock('../ClosetProvider', () => ({
  useCloset: () => ({
    ...mockCloset.current,
    refresh: () => Promise.resolve(),
    replaceLocal: () => undefined,
    removeLocal: () => undefined,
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
  setFixturesUrl(undefined);
  setCloset([]);
  mockQueue.current = { pending: 0, failed: 0 };
  mockNetwork.current = {};
  kvRemove(firstOutfitNoteKey('user-1'));
  mockParams.current = {};
});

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

    expect(screen.getByRole('button', { name: 'Gallery' })).toBeDisabled();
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

    expect(screen.getByText('YOUR CLOSET')).toBeOnTheScreen();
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

  test('Gallery opens a multi-select picker of up to 30 photos and enqueues the picks', async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///a.jpg' }, { uri: 'file:///b.heic' }] as ImagePicker.ImagePickerAsset[],
    });
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Gallery' }));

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

    await fireEvent.press(screen.getByRole('button', { name: 'Gallery' }));

    await waitFor(() => {
      expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockQueueActions.enqueue).not.toHaveBeenCalled();
  });

  test('a gallery picker failure shows the picker error', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockRejectedValue(new Error('no photo access'));
    await render(<ClosetScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Gallery' }));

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

  test('offline shows a note above the saved closet', async () => {
    setCloset(closetOf(SEVEN), 'offline');
    await render(<ClosetScreen />);

    expect(screen.getByText("You're offline. Showing your saved closet.")).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^grid-cell-/)).toHaveLength(7);
  });
});
