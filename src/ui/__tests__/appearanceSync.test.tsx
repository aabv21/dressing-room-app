// React Native's Appearance on Android, as modeled here: `setColorScheme` posts the native night mode and returns at
// once, caching the scheme the native side still reports, and no listener hears about it.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Appearance, AppState, Pressable, Text, type AppStateStatus } from 'react-native';

import { kvRemove, kvSet } from '../../lib/kv';
import { APPEARANCE_PREFERENCE_KEY, AppearanceProvider, useAppearancePreference, type AppearancePreference } from '../appearance';
import { useScheme } from '../useTheme';

type Scheme = 'light' | 'dark';
const mockNative: { phone: Scheme; override: Scheme | null; cache: Scheme } = { phone: 'dark', override: null, cache: 'dark' };
const NATIVE_DELAY_MS = 80;

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: () => mockNative.cache }));

let appStateListener: ((state: AppStateStatus) => void) | undefined;

beforeEach(() => {
  jest.useFakeTimers();
  kvRemove(APPEARANCE_PREFERENCE_KEY);
  appStateListener = undefined;
  jest.spyOn(Appearance, 'setColorScheme').mockImplementation((value) => {
    const next = value === 'light' || value === 'dark' ? value : null;
    mockNative.cache = next ?? mockNative.override ?? mockNative.phone;
    setTimeout(() => {
      mockNative.override = next;
    }, NATIVE_DELAY_MS);
  });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener;
    return { remove: jest.fn() };
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function Controls(): React.JSX.Element {
  const [, choose] = useAppearancePreference();
  const scheme = useScheme();
  return (
    <>
      <Text testID="scheme">{scheme}</Text>
      {(['system', 'light', 'dark'] as const).map((value: AppearancePreference) => (
        <Pressable key={value} accessibilityRole="button" accessibilityLabel={value} onPress={() => { choose(value); }} />
      ))}
    </>
  );
}

async function settle(ms = 3000): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

test.each([
  ['dark', 'light'],
  ['light', 'dark'],
] as const)('on a %s phone, choosing %s and then System goes back to the phone once the native change lands', async (phone, chosen) => {
  mockNative.phone = phone;
  mockNative.override = null;
  mockNative.cache = phone;
  await render(
    <AppearanceProvider>
      <Controls />
    </AppearanceProvider>,
  );
  await settle();
  expect(screen.getByTestId('scheme')).toHaveTextContent(phone);

  await fireEvent.press(screen.getByRole('button', { name: chosen }));
  await settle();
  expect(screen.getByTestId('scheme')).toHaveTextContent(chosen);

  await fireEvent.press(screen.getByRole('button', { name: 'system' }));
  await settle();
  expect(screen.getByTestId('scheme')).toHaveTextContent(phone);
});

// Android resets the night mode when it recreates the activity (expo-system-ui follows the system on each creation).
test('the stored choice is applied again on mount and each time the app comes back to the foreground', async () => {
  kvSet(APPEARANCE_PREFERENCE_KEY, 'dark');
  await render(
    <AppearanceProvider>
      <Controls />
    </AppearanceProvider>,
  );
  await settle();
  expect(Appearance.setColorScheme).toHaveBeenCalledWith('dark');

  jest.mocked(Appearance.setColorScheme).mockClear();
  await act(async () => {
    appStateListener?.('active');
    await Promise.resolve();
  });
  expect(Appearance.setColorScheme).toHaveBeenCalledWith('dark');
});
