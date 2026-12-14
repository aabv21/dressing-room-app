import { fireEvent, render, screen } from '@testing-library/react-native';
import { Appearance, Text } from 'react-native';

import { I18nProvider } from '../../i18n/I18nProvider';
import { kvGet, kvRemove, kvSet } from '../../lib/kv';
import { APPEARANCE_PREFERENCE_KEY, AppearanceProvider } from '../../ui/appearance';
import { useScheme } from '../../ui/useTheme';
import { AppearanceSection } from '../AppearanceSection';

let setColorScheme: jest.SpyInstance;

beforeEach(() => {
  kvRemove(APPEARANCE_PREFERENCE_KEY);
  kvRemove('locale-preference');
  setColorScheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function renderSection(): Promise<void> {
  await render(
    <AppearanceProvider>
      <I18nProvider>
        <AppearanceSection />
      </I18nProvider>
    </AppearanceProvider>,
  );
}

const selected = (name: string): boolean | undefined =>
  (screen.getByRole('tab', { name }).props as { accessibilityState?: { selected?: boolean } }).accessibilityState?.selected;

test('offers System, Light and Dark, with System chosen by default', async () => {
  await renderSection();

  expect(screen.getByLabelText('Appearance')).toHaveProp('accessibilityRole', 'tablist');
  expect(selected('System')).toBe(true);
  expect(selected('Light')).toBe(false);
  expect(selected('Dark')).toBe(false);
});

test('shows the stored choice', async () => {
  kvSet(APPEARANCE_PREFERENCE_KEY, 'light');

  await renderSection();

  expect(selected('Light')).toBe(true);
  expect(selected('System')).toBe(false);
});

test('choosing Dark selects it, stores it and applies it without a restart', async () => {
  await renderSection();

  await fireEvent.press(screen.getByRole('tab', { name: 'Dark' }));

  expect(selected('Dark')).toBe(true);
  expect(kvGet(APPEARANCE_PREFERENCE_KEY)).toBe('dark');
  expect(setColorScheme).toHaveBeenCalledWith('dark');
});

test('tapping the chosen option stores and changes nothing', async () => {
  await renderSection();

  await fireEvent.press(screen.getByRole('tab', { name: 'System' }));

  // The provider re-applies System on its own; nothing pins a scheme.
  expect(setColorScheme).not.toHaveBeenCalledWith('light');
  expect(setColorScheme).not.toHaveBeenCalledWith('dark');
  expect(kvGet(APPEARANCE_PREFERENCE_KEY)).toBeNull();
});

test('reads in Spanish', async () => {
  kvSet('locale-preference', 'es');

  await renderSection();

  expect(screen.getByLabelText('Apariencia')).toHaveProp('accessibilityRole', 'tablist');
  for (const name of ['Sistema', 'Claro', 'Oscuro']) expect(screen.getByRole('tab', { name })).toBeOnTheScreen();
});

// On Android, React Native's Appearance applies an override without telling useColorScheme's listeners, so
// the choice itself has to re-render every screen.
test('choosing Dark re-renders the rest of the app in dark at once, even when Appearance sends no event', async () => {
  function Probe(): React.JSX.Element {
    return <Text testID="scheme">{useScheme()}</Text>;
  }
  await render(
    <AppearanceProvider>
      <I18nProvider>
        <AppearanceSection />
        <Probe />
      </I18nProvider>
    </AppearanceProvider>,
  );
  expect(screen.getByTestId('scheme')).toHaveTextContent('light');

  await fireEvent.press(screen.getByRole('tab', { name: 'Dark' }));

  expect(screen.getByTestId('scheme')).toHaveTextContent('dark');
  await fireEvent.press(screen.getByRole('tab', { name: 'System' }));
  expect(screen.getByTestId('scheme')).toHaveTextContent('light');
});
