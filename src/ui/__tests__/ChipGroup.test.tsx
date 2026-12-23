import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ChipGroup } from '../ChipGroup';
import { palettes } from '../theme';

const options = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year', disabled: true },
] as const;

test('single select is a named radiogroup whose chips expose checked, selected and disabled', async () => {
  await render(
    <ChipGroup options={options} selected={['month']} onChange={jest.fn()} multiple={false} accessibilityLabel="Period" />,
  );
  // A container role: RNTL's role queries only match accessibility elements, so it's found by label.
  expect(screen.getByLabelText('Period')).toHaveProp('accessibilityRole', 'radiogroup');
  const month = screen.getByRole('radio', { name: 'Month' });
  expect(month).toBeChecked();
  expect(month).toBeSelected();
  const week = screen.getByRole('radio', { name: 'Week' });
  expect(week).not.toBeChecked();
  expect(week).not.toBeSelected();
  expect(screen.getByRole('radio', { name: 'Year' })).toBeDisabled();
});

test('multiple select chips are checkboxes that toggle', async () => {
  const onChange = jest.fn();
  await render(<ChipGroup options={options} selected={['week']} onChange={onChange} />);
  expect(screen.getByRole('checkbox', { name: 'Week' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Month' })).not.toBeChecked();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Month' }));
  expect(onChange).toHaveBeenCalledWith(['week', 'month']);
});

test("the selected chip's label uses weight 700, as in the mockups", async () => {
  await render(<ChipGroup options={options} selected={['month']} onChange={jest.fn()} multiple={false} />);
  expect(StyleSheet.flatten(screen.getByText('Month').props.style)).toMatchObject({ fontWeight: '700' });
});

test('pressing a chip is a selection tick; a disabled chip stays still', async () => {
  const Haptics = jest.requireMock<typeof import('expo-haptics')>('expo-haptics');
  jest.mocked(Haptics.selectionAsync).mockClear();
  await render(<ChipGroup options={options} selected={['week']} onChange={jest.fn()} />);
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Month' }));
  expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Year' }));
  expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
});

test.each(['commit', 'accent'] as const)('a selected %s chip is the accent violet with a white label', async (tone) => {
  await render(<ChipGroup options={options} selected={['month']} onChange={jest.fn()} multiple={false} tone={tone} />);
  expect(StyleSheet.flatten(screen.getByRole('radio', { name: 'Month' }).props.style)).toMatchObject({
    backgroundColor: palettes.light.selected,
    borderColor: palettes.light.selected,
  });
  expect(StyleSheet.flatten(screen.getByText('Month').props.style)).toMatchObject({ color: palettes.light.onFill });
});
