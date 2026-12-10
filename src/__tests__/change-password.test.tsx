// "Change password" from Profile: the new password twice, the reauthentication code when Auth asks for
// one, and the result. The account calls are mocked.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import ChangePasswordScreen from '../app/change-password';
import { changePassword, sendReauthCode } from '../auth/accountSecurity';
import { resetAuth } from '../test/authMock';

jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() } }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../auth/AuthProvider', () => require('../test/authMock'));
jest.mock('../auth/accountSecurity', () => ({ changePassword: jest.fn(), sendReauthCode: jest.fn() }));

const mockedChange = jest.mocked(changePassword);
const mockedSendCode = jest.mocked(sendReauthCode);

beforeEach(() => {
  jest.clearAllMocks();
  resetAuth({ email: 'ana@example.com' });
  mockedChange.mockResolvedValue({ ok: true });
  mockedSendCode.mockResolvedValue({ ok: true });
});

async function typePasswords(password: string, confirm: string): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText('New password'), password);
  await fireEvent.changeText(screen.getByLabelText('Confirm password'), confirm);
  await fireEvent.press(screen.getByRole('button', { name: 'Change password' }));
}

test('asks for the new password twice and stops a mismatch or a short one before any request', async () => {
  await render(<ChangePasswordScreen />);
  expect(screen.getByRole('header', { name: 'Change password' })).toBeOnTheScreen();

  await typePasswords('NewPassword1!', 'NewPassword2!');
  expect(screen.getByText("Passwords don't match.")).toBeOnTheScreen();
  await typePasswords('short', 'short');
  expect(screen.getByText('Use at least 8 characters.')).toBeOnTheScreen();
  expect(mockedChange).not.toHaveBeenCalled();
});

test('a change says so, and Done goes back', async () => {
  await render(<ChangePasswordScreen />);
  await typePasswords('NewPassword1!', 'NewPassword1!');

  expect(mockedChange).toHaveBeenCalledWith('NewPassword1!', null);
  expect(await screen.findByText('Your password is changed. Other phones signed in to this account will be signed out.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(router.back).toHaveBeenCalled();
});

test('when Auth asks to confirm it is you, a code goes by email and is sent with the password', async () => {
  mockedChange.mockResolvedValueOnce({ ok: false, error: 'needsCode' });
  await render(<ChangePasswordScreen />);
  await typePasswords('NewPassword1!', 'NewPassword1!');

  expect(mockedSendCode).toHaveBeenCalledTimes(1);
  expect(await screen.findByText("To confirm it's you, enter the 6-digit code sent to ana@example.com.")).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Code'), '12345');
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
  expect(screen.getByText('Enter the 6-digit code.')).toBeOnTheScreen();

  await fireEvent.changeText(screen.getByLabelText('Code'), '123456');
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
  expect(mockedChange).toHaveBeenLastCalledWith('NewPassword1!', '123456');
  expect(await screen.findByText('Your password is changed. Other phones signed in to this account will be signed out.')).toBeOnTheScreen();
});

test('a new code can be sent, and a wrong one says so', async () => {
  mockedChange.mockResolvedValueOnce({ ok: false, error: 'needsCode' }).mockResolvedValueOnce({ ok: false, error: 'auth.error.invalidCode' });
  await render(<ChangePasswordScreen />);
  await typePasswords('NewPassword1!', 'NewPassword1!');
  await screen.findByLabelText('Code');

  await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));
  expect(mockedSendCode).toHaveBeenCalledTimes(2);
  expect(await screen.findByText('A new code is on its way.')).toBeOnTheScreen();

  await fireEvent.changeText(screen.getByLabelText('Code'), '000000');
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
  expect(await screen.findByText('That code is wrong or expired.')).toBeOnTheScreen();
});

test('the same password as now, or no connection, says why', async () => {
  mockedChange.mockResolvedValueOnce({ ok: false, error: 'auth.error.samePassword' });
  await render(<ChangePasswordScreen />);
  await typePasswords('Password123!', 'Password123!');
  expect(await screen.findByText('Choose a password different from your current one.')).toBeOnTheScreen();

  mockedChange.mockResolvedValueOnce({ ok: false, error: 'auth.error.network' });
  await fireEvent.press(screen.getByRole('button', { name: 'Change password' }));
  expect(await screen.findByText("Couldn't connect. Check your internet and try again.")).toBeOnTheScreen();
});

test('a password problem found after the code step goes back to the passwords, saying why', async () => {
  mockedChange.mockResolvedValueOnce({ ok: false, error: 'needsCode' }).mockResolvedValueOnce({ ok: false, error: 'auth.error.samePassword' });
  await render(<ChangePasswordScreen />);
  await typePasswords('Password123!', 'Password123!');
  await screen.findByLabelText('Code');

  await fireEvent.changeText(screen.getByLabelText('Code'), '123456');
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));

  expect(await screen.findByText('Choose a password different from your current one.')).toBeOnTheScreen();
  expect(screen.getByLabelText('New password')).toBeOnTheScreen();
  expect(screen.queryByLabelText('Code')).toBeNull();
  expect(screen.getByRole('button', { name: 'Change password' })).toBeOnTheScreen();
});
