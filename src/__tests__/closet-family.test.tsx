// The Closet tab's Family segment: the household's shared pieces, whose each is and who has it.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import ClosetScreen from '../app/(tabs)/closet';
import type { Household } from '../household/householdModel';
import type { FamilyGarment } from '../household/householdRepository';
import { HOUSEHOLD_OFF, mockHousehold } from '../test/householdProviderMock';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../lib/publicAppConfig', () => require('../test/publicAppConfigMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('@shopify/flash-list', () => require('../test/flashListMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('react-native-reanimated', () => require('../test/reanimatedMock'));
jest.mock('../perf/useFrameStats', () => ({
  useFrameStats: () => ({ stats: { frames: 0, dropped: 0, droppedRatio: 0, p95Ms: 0, medianMs: 0 }, reset: () => undefined }),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), setParams: jest.fn(), navigate: jest.fn() },
  useIsFocused: jest.fn(() => true),
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-12-14' }));
jest.mock('../stats/wearsRepository', () => ({ listWears: jest.fn(() => new Promise(() => undefined)), deleteWear: jest.fn() }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../challenges/challengeRepository', () => require('../test/challengeClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../outfits/savedOutfits', () => require('../test/savedClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../outfits/outfitRepository', () => require('../test/outfitClientsMock'));
jest.mock('../closet/garmentRepository', () => ({ updateGarment: jest.fn(), updateGarments: jest.fn(), deleteGarments: jest.fn() }));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'ana' }) }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
jest.mock('../closet/ClosetProvider', () => ({
  useCloset: () => ({
    garments: [],
    thumbUrls: new Map<string, string>(),
    status: 'ready',
    refresh: () => Promise.resolve(),
    replaceLocal: () => undefined,
    removeLocal: () => undefined,
    patchLocal: () => undefined,
    removeManyLocal: () => undefined,
  }),
  usePendingPolling: jest.fn(),
}));
jest.mock('../closet/UploadQueueProvider', () => ({
  useUploadQueue: () => ({ pending: 0, failed: 0, enqueue: jest.fn(), enqueueReplacement: jest.fn(), retryFailed: jest.fn(), discardFailed: jest.fn() }),
}));

const HOME: Household = {
  id: 'h-1',
  name: 'Home',
  role: 'owner',
  members: [
    { userId: 'ana', displayName: 'Ana', role: 'owner', joinedAt: '2026-12-01T10:00:00Z' },
    { userId: 'bea', displayName: 'Bea', role: 'member', joinedAt: '2026-12-02T10:00:00Z' },
  ],
};
const piece = (id: string, overrides: Partial<FamilyGarment> = {}): FamilyGarment => ({
  id,
  user_id: 'bea',
  category: 'blouse',
  colors: ['white'],
  pattern: null,
  material: null,
  seasons: [],
  status: 'available',
  lent_to: null,
  photo_version: 1,
  brand: null,
  size: null,
  created_at: '2026-12-10T10:00:00Z',
  ...overrides,
});
const calls: string[] = [];
const refresh = jest.fn(() => {
  calls.push('household');
  return Promise.resolve();
});
const refreshFamily = jest.fn(() => {
  calls.push('family');
  return Promise.resolve();
});

beforeEach(() => {
  jest.clearAllMocks();
  calls.length = 0;
  mockHousehold.current = {
    ...HOUSEHOLD_OFF,
    enabled: true,
    household: HOME,
    refresh,
    refreshFamily,
    family: { garments: [piece('g-1'), piece('g-2', { category: 'skirt', status: 'lent', lent_to: 'ana' })], thumbUrls: new Map(), status: 'ready' },
  };
});

test('the Family segment shows each shared piece with whose it is and who has it, and opens it read-only', async () => {
  await render(<ClosetScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Family' }));

  await waitFor(() => {
    expect(refreshFamily).toHaveBeenCalled();
  });
  expect(screen.getByLabelText("Blouse, Bea's")).toBeTruthy();
  expect(screen.getByLabelText("Skirt, With you, Bea's")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Blouse, Bea's"));
  expect(router.push).toHaveBeenCalledWith('/family/g-1');
});

test('showing the segment reads the household first, then the family list', async () => {
  await render(<ClosetScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Family' }));
  await waitFor(() => {
    expect(calls).toEqual(['household', 'family']);
  });
});

test('a member who was removed sees the segment go, not "Nothing shared yet"', async () => {
  const view = await render(<ClosetScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Family' }));
  // The household read on focus finds the user removed; the provider drops the list with it.
  mockHousehold.current = { ...mockHousehold.current, household: null, family: { garments: [], thumbUrls: new Map(), status: 'idle' } };
  await view.rerender(<ClosetScreen />);
  expect(screen.queryByRole('tab', { name: 'Family' })).toBeNull();
  expect(screen.getByRole('tab', { name: 'Items' })).toBeSelected();
  expect(screen.queryByText('Nothing shared yet. Pieces your family shares show up here.')).toBeNull();
});

test('offline with nothing loaded shows only the error', async () => {
  mockHousehold.current = { ...mockHousehold.current, family: { garments: [], thumbUrls: new Map(), status: 'offline' } };
  await render(<ClosetScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Family' }));
  expect(screen.getByText("Couldn't load your family's pieces.")).toBeTruthy();
  expect(screen.queryByText('Nothing shared yet. Pieces your family shares show up here.')).toBeNull();
});

test('while loading, a labeled spinner and no empty text, not even a blank one', async () => {
  mockHousehold.current = { ...mockHousehold.current, family: { garments: [], thumbUrls: new Map(), status: 'idle' } };
  await render(<ClosetScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Family' }));
  expect(screen.getByLabelText("Loading your family's pieces")).toBeTruthy();
  expect(screen.queryByText(' ')).toBeNull();
  expect(screen.queryByText('Nothing shared yet. Pieces your family shares show up here.')).toBeNull();
});

test('nothing shared yet says so', async () => {
  mockHousehold.current = { ...mockHousehold.current, family: { garments: [], thumbUrls: new Map(), status: 'ready' } };
  await render(<ClosetScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Family' }));
  expect(screen.getByText('Nothing shared yet. Pieces your family shares show up here.')).toBeTruthy();
});

test('?segment=family opens it', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValueOnce({ segment: 'family' });
  await render(<ClosetScreen />);
  expect(screen.getByRole('tab', { name: 'Family' })).toBeSelected();
});

test.each([
  ['the flag is off', { enabled: false }],
  ['the user is alone in the household', { household: { ...HOME, members: HOME.members.slice(0, 1) } }],
  ['the user has no household', { household: null }],
])('there is no Family segment when %s', async (_label, overrides) => {
  mockHousehold.current = { ...mockHousehold.current, ...overrides };
  await render(<ClosetScreen />);
  expect(screen.queryByRole('tab', { name: 'Family' })).toBeNull();
  expect(screen.getByRole('tab', { name: 'Items' })).toBeTruthy();
});
