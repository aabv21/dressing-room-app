// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../../auth/AuthProvider', () => require('../../test/authMock'));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { resetAuth } from '../../test/authMock';
import { PaletteSection } from '../PaletteSection';

beforeEach(() => {
  jest.clearAllMocks();
  resetAuth();
});

test('without a season it invites the quiz and opens the palette screen', async () => {
  await render(<PaletteSection />);

  const row = screen.getByRole('button', { name: 'Color palette, not set' });
  expect(screen.getByText('Find your palette')).toBeOnTheScreen();
  expect(screen.getByText('Five questions, with an optional selfie')).toBeOnTheScreen();
  expect(row.props.accessibilityHint).toBe('Opens your color palette');
  await fireEvent.press(row);
  expect(router.push).toHaveBeenCalledWith('/palette');
});

test('with a season it names it, shows a few of its colors and opens the same screen', async () => {
  resetAuth({ profile: { color_season: 'warm_autumn' } });
  await render(<PaletteSection />);

  const row = screen.getByRole('button', { name: 'Color palette, Warm autumn' });
  expect(screen.getByText('Warm autumn')).toBeOnTheScreen();
  expect(screen.getByText('12 colors that may suit you')).toBeOnTheScreen();
  expect(screen.getAllByTestId('palette-dot')).toHaveLength(4);
  await fireEvent.press(row);
  expect(router.push).toHaveBeenCalledWith('/palette');
});

test('the row is a 44 pt target at least', async () => {
  await render(<PaletteSection />);
  const style = StyleSheet.flatten(screen.getByTestId('profile-palette').props.style as never) as { minHeight?: number };
  expect(style.minHeight).toBeGreaterThanOrEqual(44);
});
