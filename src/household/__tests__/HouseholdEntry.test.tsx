jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../HouseholdProvider', () => require('../../test/householdProviderMock'));

import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { HOUSEHOLD_OFF, mockHousehold } from '../../test/householdProviderMock';
import { HouseholdEntry } from '../HouseholdEntry';
import type { Household } from '../householdModel';

const HOME: Household = {
  id: 'h-1',
  name: 'Home',
  role: 'member',
  members: [
    { userId: 'ana', displayName: 'Ana', role: 'owner', joinedAt: '2026-12-01T10:00:00Z' },
    { userId: 'bea', displayName: 'Bea', role: 'member', joinedAt: '2026-12-02T10:00:00Z' },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockHousehold.current = HOUSEHOLD_OFF;
});

test('with the flag off it stays a "coming soon" note that says what it will do, not a control', async () => {
  await render(<HouseholdEntry />);
  expect(screen.getByText('Coming soon')).toBeTruthy();
  expect(screen.getByLabelText('Household mode, coming soon. Share pieces with your family and borrow theirs.')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

test('with the flag on and no household, it opens the Household screen', async () => {
  mockHousehold.current = { ...HOUSEHOLD_OFF, enabled: true };
  await render(<HouseholdEntry />);
  const entry = screen.getByRole('button', { name: 'Household, Share pieces with your family' });
  await fireEvent.press(entry);
  expect(router.push).toHaveBeenCalledWith('/household');
  expect(screen.queryByText('Coming soon')).toBeNull();
});

test('in a household it names it and counts its members', async () => {
  mockHousehold.current = { ...HOUSEHOLD_OFF, enabled: true, household: HOME };
  await render(<HouseholdEntry />);
  expect(screen.getByRole('button', { name: 'Household, Home · 2 members' })).toBeTruthy();
});

test('a member whose household survives a flag turned off can still reach it to leave', async () => {
  mockHousehold.current = { ...HOUSEHOLD_OFF, enabled: false, household: HOME };
  await render(<HouseholdEntry />);
  expect(screen.getByRole('button', { name: 'Household, Home · 2 members' })).toBeTruthy();
});
