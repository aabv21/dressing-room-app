jest.mock('../../lib/supabase', () => ({ supabase: {} }));
const mockAuth = { current: { status: 'signedIn', userId: 'ana' as string | null } };
jest.mock('../../auth/AuthProvider', () => ({ useAuth: () => mockAuth.current }));
jest.mock('../../lib/useOnResume', () => ({ useOnResume: jest.fn() }));
jest.mock('../householdRepository', () => ({ fetchHousehold: jest.fn(), listFamilyGarments: jest.fn() }));
jest.mock('../../closet/garmentRepository', () => ({
  garmentPhotoPath: (userId: string, garmentId: string, variant: string) => `${userId}/${garmentId}/${variant}.webp`,
  signedPhotoUrls: jest.fn(),
}));

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { signedPhotoUrls } from '../../closet/garmentRepository';
import { PUBLIC_APP_CONFIG_OFF, type PublicAppConfig } from '../../lib/publicAppConfig';
import type { Household } from '../householdModel';
import { HouseholdProvider, useHousehold } from '../HouseholdProvider';
import { fetchHousehold, listFamilyGarments, type FamilyGarment } from '../householdRepository';

const mockedFetch = jest.mocked(fetchHousehold);
const mockedList = jest.mocked(listFamilyGarments);
const mockedSign = jest.mocked(signedPhotoUrls);

const ON: PublicAppConfig = { ...PUBLIC_APP_CONFIG_OFF, household: true };
const HOME: Household = {
  id: 'h-1',
  name: 'Home',
  role: 'owner',
  members: [
    { userId: 'ana', displayName: 'Ana', role: 'owner', joinedAt: '2026-12-01T10:00:00Z' },
    { userId: 'bea', displayName: 'Bea', role: 'member', joinedAt: '2026-12-02T10:00:00Z' },
  ],
};
const BEA_TOP = { id: 'g-1', user_id: 'bea', category: 'blouse', status: 'available' } as FamilyGarment;

function Probe(): React.JSX.Element {
  const value = useHousehold();
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="refresh family"
        onPress={() => {
          void value.refreshFamily();
        }}
      />
      <Text testID="enabled">{String(value.enabled)}</Text>
      <Text testID="status">{value.status}</Text>
      <Text testID="name">{value.household?.name ?? 'none'}</Text>
      <Text testID="family">{`${value.family.status}:${value.family.garments.map((g) => g.id).join(',')}`}</Text>
      <Text testID="thumbs">{[...value.family.thumbUrls].map(([id, url]) => `${id}=${url}`).join(',')}</Text>
    </>
  );
}

const renderWith = (config: PublicAppConfig | Error) =>
  render(
    <HouseholdProvider readConfig={() => (config instanceof Error ? Promise.reject(config) : Promise.resolve(config))}>
      <Probe />
    </HouseholdProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.current = { status: 'signedIn', userId: 'ana' };
  mockedFetch.mockResolvedValue(HOME);
  mockedList.mockResolvedValue([BEA_TOP]);
  mockedSign.mockImplementation((paths) => Promise.resolve(new Map(paths.map((path) => [path, `https://signed/${path}`]))));
});

test('with the flag on, the household is read and offered', async () => {
  await renderWith(ON);
  await waitFor(() => {
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
  });
  expect(screen.getByTestId('enabled')).toHaveTextContent('true');
  expect(screen.getByTestId('name')).toHaveTextContent('Home');
});

test('with the flag off or unreadable it isn’t offered, though a member can still see and leave their household', async () => {
  await renderWith(PUBLIC_APP_CONFIG_OFF);
  await waitFor(() => {
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
  });
  expect(screen.getByTestId('enabled')).toHaveTextContent('false');
  expect(screen.getByTestId('name')).toHaveTextContent('Home');
});

test('a failed read is offline, not "no household"', async () => {
  mockedFetch.mockRejectedValue(new TypeError('Network request failed'));
  await renderWith(ON);
  await waitFor(() => {
    expect(screen.getByTestId('status')).toHaveTextContent('offline');
  });
});

test('the family view lists the other members’ shared pieces, each thumbnail signed at its owner’s path', async () => {
  await renderWith(ON);
  await waitFor(() => {
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
  });
  await act(async () => {
    await fireEvent.press(screen.getByRole('button', { name: 'refresh family' }));
    await Promise.resolve();
  });
  expect(mockedList).toHaveBeenCalledWith(['bea']);
  expect(screen.getByTestId('family')).toHaveTextContent('ready:g-1');
  expect(screen.getByTestId('thumbs')).toHaveTextContent('g-1=https://signed/bea/g-1/thumb.webp');
});

test('alone in a household, the family view asks for nothing', async () => {
  mockedFetch.mockResolvedValue({ ...HOME, members: HOME.members.slice(0, 1) });
  await renderWith(ON);
  await waitFor(() => {
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
  });
  await act(async () => {
    await fireEvent.press(screen.getByRole('button', { name: 'refresh family' }));
    await Promise.resolve();
  });
  expect(mockedList).not.toHaveBeenCalled();
  expect(screen.getByTestId('family')).toHaveTextContent('ready:');
});

test('a failed family read keeps what was shown and says offline', async () => {
  await renderWith(ON);
  await waitFor(() => {
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
  });
  await act(async () => {
    await fireEvent.press(screen.getByRole('button', { name: 'refresh family' }));
    await Promise.resolve();
  });
  mockedList.mockRejectedValue(new TypeError('Network request failed'));
  await act(async () => {
    await fireEvent.press(screen.getByRole('button', { name: 'refresh family' }));
    await Promise.resolve();
  });
  expect(screen.getByTestId('family')).toHaveTextContent('offline:g-1');
});

test('outside a provider everything is off', async () => {
  await render(<Probe />);
  expect(screen.getByTestId('enabled')).toHaveTextContent('false');
  expect(screen.getByTestId('name')).toHaveTextContent('none');
});
