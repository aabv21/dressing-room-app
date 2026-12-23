// Uses a `Stack`/`Stack.Protected` test double (not `renderRouter`'s real navigator —
// see auth-guards.test.tsx for that) because this test needs to re-render the SAME mounted tree
// across a status transition and assert which screen NAMES stayed mounted versus which were torn
// down; `renderRouter` manages its own render lifecycle per call and doesn't expose a `rerender`
// bound to a live `useAuth()` mock the way `@testing-library/react-native`'s own `render(...).rerender`
// does.
// The closet providers wrap the signed-in navigator; this suite doesn't test the closet.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`), not a module-scoped import
jest.mock('../closet/ClosetProvider', () => require('../test/closetProvidersMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
// The push syncs would load the Supabase client.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../push/pushRegistration', () => require('../test/pushClientsMock'));
// The root layout reports crashes through the Supabase client.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../lib/errorReport', () => require('../test/errorReportMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../lib/minVersion', () => require('../test/minVersionMock'));
// The signed-in layout mounts it; it would load the Supabase client through logWear.
jest.mock('../outfits/WearQueueFlusher', () => ({ WearQueueFlusher: () => null }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../closet/UploadQueueProvider', () => require('../test/closetProvidersMock'));

jest.mock('../auth/AuthProvider', () => ({
  AuthProvider: ({ children }: { children?: React.ReactNode }) => children,
  useAuth: jest.fn(() => ({
    status: 'signedOut',
    userId: null,
    onboardingComplete: false,
    email: null,
    refreshProfile: jest.fn(() => Promise.resolve(true)),
    profile: null,
    profileStatus: 'loading',
    replaceProfileLocal: jest.fn(),
  })),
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
  return { Stack, usePathname: () => '/', ThemeProvider, DarkTheme: { dark: true, colors: {}, fonts: {} }, DefaultTheme: { dark: false, colors: {}, fonts: {} } };
});

import { render, screen } from '@testing-library/react-native';

import { useAuth } from '../auth/AuthProvider';
import RootLayout from '../app/_layout';
import { householdMounts } from '../test/householdProviderMock';

const mockedUseAuth = jest.mocked(useAuth);

beforeEach(() => {
  jest.clearAllMocks();
});

test('a loading transition after the first settle keeps (auth) mounted instead of unmounting the navigator', async () => {
  mockedUseAuth.mockReturnValue({
    status: 'signedOut',
    userId: null,
    onboardingComplete: false,
    email: null,
    refreshProfile: jest.fn(() => Promise.resolve(true)),
    profile: null,
    profileStatus: 'loading',
    replaceProfileLocal: jest.fn(),
  });
  const view = await render(<RootLayout />);

  expect(screen.getByText('(auth)')).toBeTruthy();

  // Simulate AuthProvider moving back to 'loading' for a user change mid-session (e.g. the moment
  // signInWithEmail succeeds, before loadProfile resolves). Returning `null` for every 'loading'
  // would unmount '(auth)' entirely here.
  mockedUseAuth.mockReturnValue({
    status: 'loading',
    userId: 'user-1',
    onboardingComplete: false,
    email: null,
    refreshProfile: jest.fn(() => Promise.resolve(true)),
    profile: null,
    profileStatus: 'loading',
    replaceProfileLocal: jest.fn(),
  });
  await view.rerender(<RootLayout />);

  expect(screen.getByText('(auth)')).toBeTruthy();
  expect(screen.getByTestId('auth-busy-overlay')).toBeTruthy();
});

test('another account gets a new household provider, so it never sees the last account’s household', async () => {
  const signedIn = (userId: string) => ({
    status: 'signedIn' as const,
    userId,
    onboardingComplete: true,
    email: null,
    refreshProfile: jest.fn(() => Promise.resolve(true)),
    profile: null,
    profileStatus: 'loading' as const,
    replaceProfileLocal: jest.fn(),
  });
  householdMounts.count = 0;
  mockedUseAuth.mockReturnValue(signedIn('ana'));
  const view = await render(<RootLayout />);
  expect(householdMounts.count).toBe(1);

  await view.rerender(<RootLayout />);
  expect(householdMounts.count).toBe(1);

  mockedUseAuth.mockReturnValue(signedIn('bea'));
  await view.rerender(<RootLayout />);
  expect(householdMounts.count).toBe(2);
});

test('the first-ever render (never settled) renders no screen name', async () => {
  mockedUseAuth.mockReturnValue({
    status: 'loading',
    userId: null,
    onboardingComplete: false,
    email: null,
    refreshProfile: jest.fn(() => Promise.resolve(true)),
    profile: null,
    profileStatus: 'loading',
    replaceProfileLocal: jest.fn(),
  });
  await render(<RootLayout />);

  expect(screen.queryByText('(auth)')).toBeNull();
  expect(screen.queryByText('(onboarding)')).toBeNull();
  expect(screen.queryByText('(tabs)')).toBeNull();
});
