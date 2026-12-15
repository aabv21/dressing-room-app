// The launch check against `min_app_version()`: a build below it gets a blocking "Update Dressing
// Room" screen with a link to the latest build; an equal version or a failed check opens as usual.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../closet/ClosetProvider', () => require('../test/closetProvidersMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../closet/UploadQueueProvider', () => require('../test/closetProvidersMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../push/pushRegistration', () => require('../test/pushClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../lib/errorReport', () => require('../test/errorReportMock'));
jest.mock('../outfits/WearQueueFlusher', () => ({ WearQueueFlusher: () => null }));
const mockRpc = jest.fn();
jest.mock('../lib/supabase', () => ({ supabase: { rpc: (name: string) => mockRpc(name) as unknown } }));
jest.mock('../lib/appVersion', () => ({
  installedVersion: () => '1.0.0',
  runningUpdate: () => ({ updateId: null, channel: null }),
  isBelowMinimum: jest.requireActual<typeof import('../lib/appVersion')>('../lib/appVersion').isBelowMinimum,
}));
jest.mock('../auth/AuthProvider', () => ({
  AuthProvider: ({ children }: { children?: React.ReactNode }) => children,
  useAuth: () => ({
    status: 'signedOut',
    userId: null,
    onboardingComplete: false,
    email: null,
    refreshProfile: () => Promise.resolve(true),
    profile: null,
    profileStatus: 'loading',
    replaceProfileLocal: () => undefined,
  }),
}));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock('expo-router', () => {
  function StackScreen({ name }: { name: string }) {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return <Text>{name}</Text>;
  }
  function StackProtected({ guard, children }: { guard: boolean; children?: React.ReactNode }) {
    return guard ? children : null;
  }
  function Stack({ children }: { children?: React.ReactNode }) {
    return children;
  }
  Stack.Screen = StackScreen;
  Stack.Protected = StackProtected;
  // The root's theme provider passes through; root-appearance.test.tsx checks what it's given.
  const ThemeProvider = ({ children }: { children?: React.ReactNode }) => children;
  return { Stack, usePathname: () => '/welcome', ThemeProvider, DarkTheme: { dark: true, colors: {}, fonts: {} }, DefaultTheme: { dark: false, colors: {}, fonts: {} } };
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as SplashScreen from 'expo-splash-screen';
import { Linking } from 'react-native';

import RootLayout from '../app/_layout';

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.EXPO_PUBLIC_UPDATE_URL;
});

test('a build below the minimum shows only the update screen, which links to the latest build', async () => {
  mockRpc.mockResolvedValue({ data: '1.2.0', error: null });
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await render(<RootLayout />);

  await waitFor(() => {
    expect(screen.getByRole('header', { name: 'Update Dressing Room' })).toBeTruthy();
  });
  expect(screen.queryByText('(auth)')).toBeNull();
  expect(screen.getByText(/no longer supported/)).toBeTruthy();
  expect(jest.mocked(SplashScreen.hideAsync)).toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('button', { name: 'Get the update' }));
  expect(openURL).toHaveBeenCalledWith('https://aabv21.github.io/dressing-room-privacy/');
});

test.each([
  ['the same version', () => Promise.resolve({ data: '1.0.0', error: null })],
  ['a failed check', () => Promise.reject(new TypeError('Network request failed'))],
])('%s opens the app as usual', async (_name, answer) => {
  mockRpc.mockImplementation(answer);
  await render(<RootLayout />);

  await waitFor(() => {
    expect(mockRpc).toHaveBeenCalledWith('min_app_version');
  });
  expect(screen.getByText('(auth)')).toBeTruthy();
  expect(screen.queryByRole('header', { name: 'Update Dressing Room' })).toBeNull();
});
