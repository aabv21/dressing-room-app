// "Change email" from Profile: the new address, then the code from either email until the change is
// done, and a change already waiting when the screen opens. The account calls are mocked.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import ChangeEmailScreen from '../app/change-email';
import { changeEmail, confirmEmailChange, fetchEmailChangeEnabled, loadSecurityState, type SecurityState } from '../auth/accountSecurity';
import { resetAuth } from '../test/authMock';

jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() } }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../auth/AuthProvider', () => require('../test/authMock'));
jest.mock('../auth/accountSecurity', () => ({
  changeEmail: jest.fn(),
  confirmEmailChange: jest.fn(),
  loadSecurityState: jest.fn(),
  fetchEmailChangeEnabled: jest.fn(),
}));

const mockedLoad = jest.mocked(loadSecurityState);
const mockedChange = jest.mocked(changeEmail);
const mockedConfirm = jest.mocked(confirmEmailChange);

const STATE: SecurityState = { email: 'ana@example.com', pendingEmail: null, hasPassword: true, providers: [] };
const ADDRESSES = { next: 'new@example.com', current: 'ana@example.com' };

beforeEach(() => {
  jest.clearAllMocks();
  resetAuth({ email: 'ana@example.com' });
  mockedLoad.mockResolvedValue(STATE);
  mockedChange.mockResolvedValue({ ok: true, pending: true });
  mockedConfirm.mockResolvedValue({ ok: true, done: true });
  jest.mocked(fetchEmailChangeEnabled).mockResolvedValue(true);
});

async function ask(email: string): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText('New email'), email);
  await fireEvent.press(screen.getByRole('button', { name: 'Send the code' }));
}

async function enter(code: string): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText('Code'), code);
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
}

test('says where the codes go, and stops an empty, malformed or unchanged address', async () => {
  await render(<ChangeEmailScreen />);

  expect(await screen.findByText('Your email now: ana@example.com')).toBeOnTheScreen();
  expect(
    screen.getByText('A code goes to your new address, and to your current one if your account requires both.'),
  ).toBeOnTheScreen();
  await ask('');
  expect(screen.getByText('Enter your email.')).toBeOnTheScreen();
  await ask('ana@example');
  expect(screen.getByText('Enter a valid email address.')).toBeOnTheScreen();
  await ask(' ANA@example.com ');
  expect(screen.getByText("That's already your email.")).toBeOnTheScreen();
  expect(mockedChange).not.toHaveBeenCalled();
});

test('a code from either email finishes the change', async () => {
  await render(<ChangeEmailScreen />);
  await screen.findByLabelText('New email');
  await ask(' new@example.com ');

  expect(mockedChange).toHaveBeenCalledWith('new@example.com');
  expect(await screen.findByText("Enter the code sent to new@example.com or to ana@example.com. If your account requires both, you'll be asked for the other one.")).toBeOnTheScreen();
  await enter('123456');

  expect(mockedConfirm).toHaveBeenCalledWith('123456', ADDRESSES);
  expect(await screen.findByText('Your email is now new@example.com.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(router.back).toHaveBeenCalled();
});

test('when both addresses must confirm, the first code asks for the other', async () => {
  mockedConfirm.mockResolvedValueOnce({ ok: true, done: false }).mockResolvedValueOnce({ ok: true, done: true });
  await render(<ChangeEmailScreen />);
  await screen.findByLabelText('New email');
  await ask('new@example.com');
  await enter('123456');

  expect(await screen.findByText('One confirmed. Now enter the code sent to the other address.')).toBeOnTheScreen();
  expect(screen.getByLabelText('Code').props.value).toBe('');
  await enter('654321');
  expect(await screen.findByText('Your email is now new@example.com.')).toBeOnTheScreen();
});

test('a change already waiting opens on the code, which can be sent again or dropped for another address', async () => {
  mockedLoad.mockResolvedValue({ ...STATE, pendingEmail: 'new@example.com' });
  await render(<ChangeEmailScreen />);

  expect(await screen.findByText("Enter the code sent to new@example.com or to ana@example.com. If your account requires both, you'll be asked for the other one.")).toBeOnTheScreen();
  await enter('12');
  expect(screen.getByText('Enter the 6-digit code.')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: 'Send the codes again' }));
  expect(mockedChange).toHaveBeenCalledWith('new@example.com');
  expect(await screen.findByText('New codes are on their way.')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: 'Use a different email' }));
  expect(screen.getByLabelText('New email')).toBeOnTheScreen();
});

test('an address in use, a wrong code and too many requests use the sign-in messages', async () => {
  mockedChange.mockResolvedValueOnce({ ok: false, error: 'auth.error.emailInUse' });
  await render(<ChangeEmailScreen />);
  await screen.findByLabelText('New email');
  await ask('taken@example.com');
  expect(await screen.findByText('That email is already in use.')).toBeOnTheScreen();

  mockedChange.mockResolvedValueOnce({ ok: false, error: 'auth.error.rateLimited' });
  await ask('new@example.com');
  expect(await screen.findByText('Too many attempts. Try again in a moment.')).toBeOnTheScreen();

  await ask('new@example.com');
  mockedConfirm.mockResolvedValueOnce({ ok: false, error: 'auth.error.invalidCode' });
  await enter('000000');
  expect(await screen.findByText('That code is wrong or expired.')).toBeOnTheScreen();
});

test('opened while the server keeps it off (a link, say), it changes nothing and only goes back', async () => {
  jest.mocked(fetchEmailChangeEnabled).mockResolvedValue(false);
  await render(<ChangeEmailScreen />);

  expect(await screen.findByText("Changing your email isn't available.")).toBeOnTheScreen();
  expect(screen.queryByLabelText('New email')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(router.back).toHaveBeenCalled();
  expect(mockedChange).not.toHaveBeenCalled();
});
