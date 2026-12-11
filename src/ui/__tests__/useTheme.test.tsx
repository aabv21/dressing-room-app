import { render, renderHook } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { colors } from '../theme';
import { makeStyles, schemeOf, useTheme, type Palette } from '../useTheme';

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

  expect(result.current).toEqual(colors);
});

test('null and an unknown scheme read as light', async () => {
  expect(schemeOf(null)).toBe('light');
  expect(schemeOf(undefined)).toBe('light');
  expect(schemeOf('unspecified')).toBe('light');
  expect(schemeOf('dark')).toBe('dark');

  mockScheme.mockReturnValue(null);
  const { result } = await renderHook(() => useTheme());
  expect(result.current.ink).toBe(colors.ink);
});

test('makeStyles hands the palette to the factory and returns its sheet', async () => {
  const useStyles = makeStyles(textSheet);

  const { result } = await renderHook(() => useStyles());

  expect(result.current.text.color).toBe(colors.ink);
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

test('a dark scheme builds its own sheet, with the light values for now', async () => {
  const factory = jest.fn(textSheet);
  const useStyles = makeStyles(factory);

  const light = await renderHook(() => useStyles());
  mockScheme.mockReturnValue('dark');
  const dark = await renderHook(() => useStyles());
  mockScheme.mockReturnValue('light');
  const lightAgain = await renderHook(() => useStyles());

  expect(factory).toHaveBeenCalledTimes(2);
  expect(dark.result.current).not.toBe(light.result.current);
  expect(dark.result.current.text.color).toBe(colors.ink);
  expect(lightAgain.result.current).toBe(light.result.current);
});

test('a dark scheme answers the light palette for now', async () => {
  mockScheme.mockReturnValue('dark');

  const { result } = await renderHook(() => useTheme());

  expect(result.current).toEqual(colors);
});
