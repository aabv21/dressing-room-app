import { render, renderHook } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { palettes } from '../theme';
import { LightOnly, makeStyles, schemeOf, useScheme, useTheme, type Palette } from '../useTheme';

const mockScheme = jest.fn<'light' | 'dark' | null, []>(() => 'light');
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockScheme(),
}));

beforeEach(() => {
  mockScheme.mockReturnValue('light');
});

const textSheet = (c: Palette) => StyleSheet.create({ text: { color: c.ink } });

test('useTheme returns the light palette', async () => {
  const { result } = await renderHook(() => useTheme());

  expect(result.current).toBe(palettes.light);
});

test('null and an unknown scheme read as light', async () => {
  expect(schemeOf(null)).toBe('light');
  expect(schemeOf(undefined)).toBe('light');
  expect(schemeOf('unspecified')).toBe('light');
  expect(schemeOf('dark')).toBe('dark');

  mockScheme.mockReturnValue(null);
  const { result } = await renderHook(() => useTheme());
  expect(result.current.ink).toBe(palettes.light.ink);
});

test('makeStyles hands the palette to the factory and returns its sheet', async () => {
  const useStyles = makeStyles(textSheet);

  const { result } = await renderHook(() => useStyles());

  expect(result.current.text.color).toBe(palettes.light.ink);
});

test('two components share one sheet per scheme', async () => {
  const factory = jest.fn(textSheet);
  const useStyles = makeStyles(factory);
  const seen: unknown[] = [];
  function Host({ label }: { label: string }): React.JSX.Element {
    const styles = useStyles();
    seen.push(styles);
    return <Text style={styles.text}>{label}</Text>;
  }

  await render(
    <>
      <Host label="one" />
      <Host label="two" />
    </>,
  );

  expect(factory).toHaveBeenCalledTimes(1);
  expect(seen).toHaveLength(2);
  expect(seen[0]).toBe(seen[1]);
});

test('a dark scheme builds its own sheet from the dark palette', async () => {
  const factory = jest.fn(textSheet);
  const useStyles = makeStyles(factory);

  const light = await renderHook(() => useStyles());
  mockScheme.mockReturnValue('dark');
  const dark = await renderHook(() => useStyles());
  mockScheme.mockReturnValue('light');
  const lightAgain = await renderHook(() => useStyles());

  expect(factory).toHaveBeenCalledTimes(2);
  expect(dark.result.current.text.color).toBe(palettes.dark.ink);
  expect(dark.result.current.text.color).not.toBe(palettes.light.ink);
  expect(lightAgain.result.current).toBe(light.result.current);
});

test('a dark scheme answers the dark palette', async () => {
  mockScheme.mockReturnValue('dark');

  const { result } = await renderHook(() => useTheme());

  expect(result.current).toBe(palettes.dark);
});

test("useScheme answers the phone's scheme", async () => {
  mockScheme.mockReturnValue('dark');
  expect((await renderHook(() => useScheme())).result.current).toBe('dark');
  mockScheme.mockReturnValue(null);
  expect((await renderHook(() => useScheme())).result.current).toBe('light');
});

test('LightOnly keeps the light palette, sheet and scheme under a dark phone', async () => {
  mockScheme.mockReturnValue('dark');
  const useStyles = makeStyles(textSheet);
  const wrapper = ({ children }: { children: React.ReactNode }) => <LightOnly>{children}</LightOnly>;

  const { result } = await renderHook(() => ({ theme: useTheme(), sheet: useStyles(), scheme: useScheme() }), { wrapper });

  expect(result.current.theme).toBe(palettes.light);
  expect(result.current.sheet.text.color).toBe(palettes.light.ink);
  expect(result.current.scheme).toBe('light');
});
