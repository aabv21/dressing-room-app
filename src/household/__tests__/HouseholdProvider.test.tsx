jest.mock('../../lib/supabase', () => ({ supabase: {} }));
const mockAuth = { current: { status: 'signedIn', userId: 'ana' as string | null } };
jest.mock('../../auth/AuthProvider', () => ({ useAuth: () => mockAuth.current }));
jest.mock('../../lib/useOnResume', () => ({ useOnResume: jest.fn() }));
jest.mock('../householdRepository', () => ({ fetchHousehold: jest.fn(), listFamilyGarments: jest.fn(), borrowGarment: jest.fn(), returnGarment: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(() => ({ id: 'g-1' })),
}));
jest.mock('../../closet/garmentRepository', () => ({
  FAMILY_PHOTO_EXPIRY_S: 600,
  garmentPhotoPath: (userId: string, garmentId: string, variant: string) => `${userId}/${garmentId}/${variant}.webp`,
  signedPhotoUrls: jest.fn(),
}));

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import FamilyGarmentScreen from '../../app/family/[id]';
import { signedPhotoUrls } from '../../closet/garmentRepository';
import { PUBLIC_APP_CONFIG_OFF, type PublicAppConfig } from '../../lib/publicAppConfig';
import { useOnResume } from '../../lib/useOnResume';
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="refresh household"
        onPress={() => {
          void value.refresh();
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

const renderWith = (config: PublicAppConfig | Error | (() => Promise<PublicAppConfig>)) =>
  render(
    <HouseholdProvider
      readConfig={typeof config === 'function' ? config : () => (config instanceof Error ? Promise.reject(config) : Promise.resolve(config))}
    >
      <Probe />
    </HouseholdProvider>,
  );

async function press(name: string): Promise<void> {
  await act(async () => {
    await fireEvent.press(screen.getByRole('button', { name }));
    await Promise.resolve();
  });
}

async function ready(): Promise<void> {
  await waitFor(() => {
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
  });
}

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

test('a config read that fails later keeps the last answer: the feature doesn’t vanish mid-use', async () => {
  const readConfig = jest.fn<Promise<PublicAppConfig>, []>().mockResolvedValueOnce(ON).mockRejectedValue(new TypeError('Network request failed'));
  await renderWith(readConfig);
  await ready();
  expect(screen.getByTestId('enabled')).toHaveTextContent('true');
  await press('refresh household');
  expect(readConfig).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('enabled')).toHaveTextContent('true');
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
  // Short-lived links: 10 minutes, not the hour the user's own photos get.
  expect(mockedSign).toHaveBeenCalledWith(['bea/g-1/thumb.webp'], undefined, 600);
});

test('before the household was read, the family list is neither read nor called empty', async () => {
  let arrive: (value: Household) => void = () => undefined;
  mockedFetch.mockReturnValue(
    new Promise<Household>((resolve) => {
      arrive = resolve;
    }),
  );
  await renderWith(ON);
  await press('refresh family');
  expect(mockedList).not.toHaveBeenCalled();
  expect(screen.getByTestId('family')).toHaveTextContent('idle:');

  await act(async () => {
    arrive(HOME);
    await Promise.resolve();
  });
  await press('refresh family');
  expect(screen.getByTestId('family')).toHaveTextContent('ready:g-1');
});

test.each([
  ['the user is removed or leaves', null],
  ['the only other member leaves', { ...HOME, members: HOME.members.slice(0, 1) }],
  ['the user moves to another household', { ...HOME, id: 'h-2' }],
])('when %s, the family list and its photo links go at once', async (_label, next) => {
  await renderWith(ON);
  await ready();
  await press('refresh family');
  expect(screen.getByTestId('family')).toHaveTextContent('ready:g-1');

  mockedFetch.mockResolvedValue(next);
  await press('refresh household');
  expect(screen.getByTestId('family')).toHaveTextContent('idle:');
  expect(screen.getByTestId('thumbs')).toHaveTextContent('');
});

test('a family list that arrives after the household changed is never shown', async () => {
  await renderWith(ON);
  await ready();
  let arrive: (value: FamilyGarment[]) => void = () => undefined;
  mockedList.mockReturnValue(
    new Promise<FamilyGarment[]>((resolve) => {
      arrive = resolve;
    }),
  );
  await press('refresh family');
  mockedFetch.mockResolvedValue(null);
  await press('refresh household');
  await act(async () => {
    arrive([BEA_TOP]);
    await Promise.resolve();
  });
  expect(screen.getByTestId('family')).toHaveTextContent('idle:');
});

test('coming back to the app reads the household again, and the family list once it was asked for', async () => {
  const resume = (): void => {
    jest.mocked(useOnResume).mock.calls.at(-1)?.[0]();
  };
  await renderWith(ON);
  await ready();
  mockedFetch.mockClear();
  await act(async () => {
    resume();
    await Promise.resolve();
  });
  expect(mockedFetch).toHaveBeenCalledTimes(1);
  expect(mockedList).not.toHaveBeenCalled();

  await press('refresh family');
  mockedList.mockClear();
  await act(async () => {
    resume();
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(mockedList).toHaveBeenCalledTimes(1);
  });
});

test('a cold link to a family piece, opened while the household loads, waits and then shows it', async () => {
  let arrive: (value: Household) => void = () => undefined;
  mockedFetch.mockReturnValue(
    new Promise<Household>((resolve) => {
      arrive = resolve;
    }),
  );
  mockedList.mockResolvedValue([{ ...BEA_TOP, colors: [], brand: null, size: null, photo_version: 1 }]);
  await render(
    <HouseholdProvider readConfig={() => Promise.resolve(ON)}>
      <FamilyGarmentScreen />
    </HouseholdProvider>,
  );
  expect(screen.queryByText("This piece isn't shared with you")).toBeNull();
  expect(mockedList).not.toHaveBeenCalled();

  await act(async () => {
    arrive(HOME);
    await Promise.resolve();
  });
  expect(await screen.findByText("Bea's · shared with your household")).toBeTruthy();
  expect(screen.queryByText("This piece isn't shared with you")).toBeNull();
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
