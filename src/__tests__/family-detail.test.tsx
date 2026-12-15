jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(() => ({ id: 'g-1' })),
  useIsFocused: jest.fn(() => true),
}));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'ana' }) }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
jest.mock('../household/householdRepository', () => ({ borrowGarment: jest.fn(), returnGarment: jest.fn() }));
jest.mock('../closet/garmentRepository', () => ({
  FAMILY_PHOTO_EXPIRY_S: 600,
  garmentPhotoPath: (userId: string, garmentId: string, variant: string) => `${userId}/${garmentId}/${variant}.webp`,
  signedPhotoUrls: jest.fn(() => Promise.resolve(new Map())),
}));

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';

import { signedPhotoUrls } from '../closet/garmentRepository';

import FamilyGarmentScreen from '../app/family/[id]';
import type { Household } from '../household/householdModel';
import { borrowGarment, returnGarment, type FamilyGarment } from '../household/householdRepository';
import { HOUSEHOLD_OFF, mockHousehold } from '../test/householdProviderMock';

const mockedBorrow = jest.mocked(borrowGarment);
const mockedReturn = jest.mocked(returnGarment);

const HOME: Household = {
  id: 'h-1',
  name: 'Home',
  role: 'member',
  members: [
    { userId: 'ana', displayName: 'Ana', role: 'member', joinedAt: '2026-12-02T10:00:00Z' },
    { userId: 'bea', displayName: 'Bea', role: 'owner', joinedAt: '2026-12-01T10:00:00Z' },
    { userId: 'cata', displayName: 'Cata', role: 'member', joinedAt: '2026-12-03T10:00:00Z' },
  ],
};
const BLOUSE: FamilyGarment = {
  id: 'g-1',
  user_id: 'bea',
  category: 'blouse',
  colors: ['white', 'navy'],
  pattern: null,
  material: null,
  seasons: [],
  status: 'available',
  lent_to: null,
  photo_version: 1,
  brand: 'Acme',
  size: 'M',
  created_at: '2026-12-10T10:00:00Z',
};
const refreshFamily = jest.fn(() => Promise.resolve());

function withPiece(overrides: Partial<FamilyGarment>): void {
  mockHousehold.current = { ...mockHousehold.current, family: { garments: [{ ...BLOUSE, ...overrides }], thumbUrls: new Map(), status: 'ready' } };
}

let announceSpy: jest.SpiedFunction<typeof AccessibilityInfo.announceForAccessibility>;

beforeEach(() => {
  jest.clearAllMocks();
  refreshFamily.mockImplementation(() => Promise.resolve());
  announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  mockHousehold.current = { ...HOUSEHOLD_OFF, enabled: true, household: HOME, refreshFamily };
  withPiece({});
});

test('a member’s shared piece reads as theirs, with its colors, brand and size, and nothing to edit', async () => {
  await render(<FamilyGarmentScreen />);
  expect(screen.getByRole('header', { name: 'Blouse' })).toBeTruthy();
  expect(screen.getByText("Bea's · shared with your household")).toBeTruthy();
  expect(screen.getByText('White, Navy')).toBeTruthy();
  expect(screen.getByText('Acme')).toBeTruthy();
  expect(screen.getByText('M')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
});

test('its photo link is short-lived, like the grid’s', async () => {
  await render(<FamilyGarmentScreen />);
  await waitFor(() => {
    expect(signedPhotoUrls).toHaveBeenCalledWith(['bea/g-1/full.webp'], undefined, 600);
  });
});

test('Borrow lends it to the user, reads the family again, then shows and says it worked', async () => {
  mockedBorrow.mockResolvedValue('lent');
  await render(<FamilyGarmentScreen />);
  refreshFamily.mockClear();
  await fireEvent.press(screen.getByRole('button', { name: 'Borrow' }));
  expect(mockedBorrow).toHaveBeenCalledWith('g-1');
  expect(await screen.findByText('Borrowed. Bea sees that you have it.')).toBeTruthy();
  expect(refreshFamily).toHaveBeenCalled();
  expect(announceSpy).toHaveBeenCalledWith('Borrowed. Bea sees that you have it.');
});

test('a second tap while the list is read again doesn’t borrow twice', async () => {
  mockedBorrow.mockResolvedValue('lent');
  let finish: () => void = () => undefined;
  refreshFamily.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await render(<FamilyGarmentScreen />);
  refreshFamily.mockClear();
  await fireEvent.press(screen.getByRole('button', { name: 'Borrow' }));
  await waitFor(() => {
    expect(refreshFamily).toHaveBeenCalled();
  });
  expect(screen.getByRole('button', { name: 'Borrow' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Borrow' }));
  expect(mockedBorrow).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Borrowed. Bea sees that you have it.')).toBeNull();

  finish();
  expect(await screen.findByText('Borrowed. Bea sees that you have it.')).toBeTruthy();
});

test('a piece someone took first says it isn’t available anymore, also out loud on iOS', async () => {
  mockedBorrow.mockResolvedValue('unavailable');
  await render(<FamilyGarmentScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Borrow' }));
  expect(await screen.findByText("It isn't available anymore.")).toBeTruthy();
  expect(announceSpy).toHaveBeenCalledWith("It isn't available anymore.");
});

test('an error clears on a success', async () => {
  mockedBorrow.mockResolvedValueOnce('network').mockResolvedValueOnce('lent');
  await render(<FamilyGarmentScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Borrow' }));
  expect(await screen.findByText("You're offline. Try again when you're connected.")).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Borrow' }));
  expect(await screen.findByText('Borrowed. Bea sees that you have it.')).toBeTruthy();
  expect(screen.queryByText("You're offline. Try again when you're connected.")).toBeNull();
});

test('lent to the user: Give it back', async () => {
  withPiece({ status: 'lent', lent_to: 'ana' });
  mockedReturn.mockResolvedValue('returned');
  await render(<FamilyGarmentScreen />);
  expect(screen.getByText('You have it right now. Tap Give it back once it’s back with its owner.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Borrow' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Give it back' }));
  expect(mockedReturn).toHaveBeenCalledWith('g-1');
  expect(await screen.findByText('Given back.')).toBeTruthy();
});

test('lent to another member: who has it, and no action', async () => {
  withPiece({ status: 'lent', lent_to: 'cata' });
  await render(<FamilyGarmentScreen />);
  expect(screen.getByText('Cata has it right now.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Borrow' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Give it back' })).toBeNull();
});

test('in the laundry it can’t be borrowed', async () => {
  withPiece({ status: 'laundry' });
  await render(<FamilyGarmentScreen />);
  expect(screen.getByText("It isn't available right now: in the laundry.")).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Borrow' })).toBeNull();
});

test('a piece no longer shared says so, with the way back', async () => {
  mockHousehold.current = { ...mockHousehold.current, family: { garments: [], thumbUrls: new Map(), status: 'ready' } };
  await render(<FamilyGarmentScreen />);
  expect(screen.getByText("This piece isn't shared with you")).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to your closet' }));
  expect(router.back).toHaveBeenCalled();
});

test('opened before the family list loaded, it reads it', async () => {
  mockHousehold.current = { ...mockHousehold.current, family: { garments: [], thumbUrls: new Map(), status: 'idle' } };
  await render(<FamilyGarmentScreen />);
  expect(refreshFamily).toHaveBeenCalled();
  expect(screen.queryByText("This piece isn't shared with you")).toBeNull();
});

test('opened while the household itself loads, it waits for it before reading the list', async () => {
  mockHousehold.current = { ...mockHousehold.current, status: 'loading', household: null, family: { garments: [], thumbUrls: new Map(), status: 'idle' } };
  await render(<FamilyGarmentScreen />);
  expect(refreshFamily).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Loading your family's pieces")).toBeTruthy();
  expect(screen.queryByText("This piece isn't shared with you")).toBeNull();
});

test('a household that couldn’t be read says so with a retry, not "isn’t shared with you"', async () => {
  const refresh = jest.fn(() => Promise.resolve());
  mockHousehold.current = {
    ...mockHousehold.current,
    status: 'offline',
    household: null,
    refresh,
    family: { garments: [], thumbUrls: new Map(), status: 'idle' },
  };
  await render(<FamilyGarmentScreen />);
  expect(screen.getByText("Couldn't load your family's pieces.")).toBeTruthy();
  expect(screen.queryByText("This piece isn't shared with you")).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(refresh).toHaveBeenCalled();
  await waitFor(() => {
    expect(refreshFamily).toHaveBeenCalled();
  });
});
