import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { SegmentTabs } from '../SegmentTabs';
import { palettes } from '../../ui/theme';

const OPTIONS = [
  { value: 'crop', label: 'Crop' },
  { value: 'color', label: 'Color' },
] as const;

function colorOf(label: string): unknown {
  return (StyleSheet.flatten(screen.getByText(label).props.style as object) as { color?: unknown }).color;
}

test('on a light screen the unselected tab reads muted on the glass pill', async () => {
  await render(<SegmentTabs options={OPTIONS} value="crop" onChange={jest.fn()} accessibilityLabel="Edit" />);

  expect(colorOf('Color')).toBe(palettes.light.muted);
  expect(colorOf('Crop')).toBe(palettes.light.onFill);
});

test('on a dark screen the unselected tab reads light, on a dark pill', async () => {
  await render(<SegmentTabs options={OPTIONS} value="crop" onChange={jest.fn()} accessibilityLabel="Edit" tone="dark" />);

  expect(colorOf('Color')).toBe(palettes.light.mutedOnDark);
  expect(colorOf('Crop')).toBe(palettes.light.onFill);
  const track = StyleSheet.flatten(screen.getByLabelText('Edit').props.style as object) as { backgroundColor?: unknown };
  expect(track.backgroundColor).toBe(palettes.light.night);
});

test('a long label (es "Estadísticas" among five) shrinks to fit its segment instead of being cut off, and keeps a 44 pt target', async () => {
  const five = ['Prendas', 'Estadísticas', 'Diario', 'Guardados', 'Familia'].map((label) => ({ value: label, label }));
  await render(<SegmentTabs options={five} value="Prendas" onChange={jest.fn()} accessibilityLabel="Secciones" />);

  const label = screen.getByText('Estadísticas');
  expect(label.props.numberOfLines).toBe(1);
  expect(label.props.adjustsFontSizeToFit).toBe(true);
  expect(label.props.minimumFontScale).toBeGreaterThanOrEqual(0.7);
  const segment = screen.getByRole('tab', { name: 'Estadísticas' });
  const { minHeight } = StyleSheet.flatten(segment.props.style as object) as { minHeight: number };
  const slop = segment.props.hitSlop as { top: number; bottom: number };
  expect(minHeight + slop.top + slop.bottom).toBeGreaterThanOrEqual(44);
});
