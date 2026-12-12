import { fireEvent, render, screen } from '@testing-library/react-native';

import { CodeField } from '../CodeField';

test('one field for every emailed code: 6 digits on the number pad, filled from the message', async () => {
  const onChangeText = jest.fn();
  await render(
    <CodeField value="" onChangeText={onChangeText} testID="the-code" />,
  );

  const field = screen.getByLabelText('Code');
  expect(field.props.placeholder).toBe('6-digit code');
  expect(field.props.keyboardType).toBe('number-pad');
  expect(field.props.autoComplete).toBe('one-time-code');
  expect(field.props.textContentType).toBe('oneTimeCode');
  expect(field.props.maxLength).toBe(6);
  expect(screen.getByTestId('the-code')).toBe(field);

  await fireEvent.changeText(field, '123456');
  expect(onChangeText).toHaveBeenCalledWith('123456');
});

test('an error shows under it', async () => {
  await render(
    <CodeField value="12" onChangeText={jest.fn()} error="Enter the 6-digit code." />,
  );

  expect(screen.getByText('Enter the 6-digit code.')).toBeOnTheScreen();
});
