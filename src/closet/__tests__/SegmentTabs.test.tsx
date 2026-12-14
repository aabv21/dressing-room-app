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
