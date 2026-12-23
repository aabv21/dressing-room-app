// The root layout's system surfaces follow the app's scheme: the stored Appearance choice applied before the first
// render, the status bar's icons, the root view's background and React Navigation's theme. The first test loads
// the layout, so it must run first.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`), not a module-scoped import
jest.mock('../closet/ClosetProvider', () => require('../test/closetProvidersMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../push/pushRegistration', () => require('../test/pushClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../lib/errorReport', () => require('../test/errorReportMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../lib/minVersion', () => require('../test/minVersionMock'));
jest.mock('../outfits/WearQueueFlusher', () => ({ WearQueueFlusher: () => null }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../closet/UploadQueueProvider', () => require('../test/closetProvidersMock'));
jest.mock('../auth/AuthProvider', () => ({
  AuthProvider: ({ children }: { children?: React.ReactNode }) => children,
  useAuth: () => ({ status: 'signedOut', userId: null, onboardingComplete: false, email: null, profile: null, profileStatus: 'loading' }),
}));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: jest.fn(() => Promise.resolve()) }));

const mockStatusBar = jest.fn<null, [{ style?: string }]>(() => null);
jest.mock('expo-status-bar', () => ({ StatusBar: (props: { style?: string }) => mockStatusBar(props) }));

type NavTheme = { dark: boolean; colors: { background: string } };
const mockThemeProvider = jest.fn<null, [{ value: NavTheme }]>();
jest.mock('expo-router', () => {
  function Stack({ children }: { children?: React.ReactNode }) {
    return children;
  }
  Stack.Screen = () => null;
  Stack.Protected = ({ guard, children }: { guard: boolean; children?: React.ReactNode }) => (guard ? children : null);
  return {
    Stack,
    usePathname: () => '/',
    ThemeProvider: ({ value, children }: { value: NavTheme; children?: React.ReactNode }) => {
      mockThemeProvider({ value });
      return children;
    },
    DarkTheme: { dark: true, colors: {}, fonts: {} },
    DefaultTheme: { dark: false, colors: {}, fonts: {} },
  };
});

const mockScheme = jest.fn<'light' | 'dark', []>(() => 'light');
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: () => mockScheme() }));

import { render } from '@testing-library/react-native';
import * as SystemUI from 'expo-system-ui';
import { Appearance } from 'react-native';

import { kvSet } from '../lib/kv';
import { palettes } from '../ui/theme';

let setColorScheme: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  setColorScheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
});

/** The root layout, loaded on first use, so its module-scope setup runs after the test's kv write. */
function loadRootLayout(): () => React.JSX.Element {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded after the kv write, not hoisted like an import
  return (require('../app/_layout') as { default: () => React.JSX.Element }).default;
}

test('the stored Appearance choice is applied when the app loads, before the first render', () => {
  kvSet('appearance-preference', 'dark');

  loadRootLayout();

  expect(setColorScheme).toHaveBeenCalledWith('dark');
});

// Appearance's override reaches no useColorScheme listener on Android, so the root reads the choice itself.
test('with Dark chosen on a light phone, the status bar, the root view and navigation are dark', async () => {
  kvSet('appearance-preference', 'dark');
  mockScheme.mockReturnValue('light');
  const RootLayout = loadRootLayout();

  await render(<RootLayout />);

  expect(mockStatusBar).toHaveBeenLastCalledWith({ style: 'light' });
  expect(SystemUI.setBackgroundColorAsync).toHaveBeenLastCalledWith(palettes.dark.gradients.background[0]);
  expect(mockThemeProvider.mock.lastCall?.[0].value.dark).toBe(true);
  kvSet('appearance-preference', 'system');
});

test.each(['light', 'dark'] as const)("following a %s phone, the status bar's icons, the root view and navigation take the palette", async (scheme) => {
  mockScheme.mockReturnValue(scheme);
  const RootLayout = loadRootLayout();
  const c = scheme === 'dark' ? palettes.dark : palettes.light;

  await render(<RootLayout />);

  expect(mockStatusBar).toHaveBeenLastCalledWith({ style: scheme === 'dark' ? 'light' : 'dark' });
  expect(SystemUI.setBackgroundColorAsync).toHaveBeenLastCalledWith(c.gradients.background[0]);
  const theme = mockThemeProvider.mock.lastCall?.[0].value;
  expect(theme?.dark).toBe(scheme === 'dark');
  expect(theme?.colors.background).toBe(c.gradients.background[0]);
});
