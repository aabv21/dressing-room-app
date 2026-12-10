// Profile's "Sign-in and security": the two changes for an email account, a line for a Google or Apple
// one, and a change waiting for its confirmation.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { loadSecurityState, type SecurityState } from '../../auth/accountSecurity';
import { SecuritySection } from '../SecuritySection';

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useIsFocused: () => true }));
jest.mock('../../auth/accountSecurity', () => ({ loadSecurityState: jest.fn() }));

const mockedLoad = jest.mocked(loadSecurityState);
const EMAIL: SecurityState = { email: 'ana@example.com', pendingEmail: null, hasPassword: true, providers: [] };

beforeEach(() => {
  jest.clearAllMocks();
});

test('an email account can change its password and its email', async () => {
  mockedLoad.mockResolvedValue(EMAIL);
  await render(<SecuritySection />);

  await fireEvent.press(await screen.findByRole('button', { name: 'Change password' }));
  expect(router.push).toHaveBeenLastCalledWith('/change-password');
  await fireEvent.press(screen.getByRole('button', { name: 'Change email' }));
  expect(router.push).toHaveBeenLastCalledWith('/change-email');
});

test.each([
  [['google'], 'You sign in with Google. Your password and email are managed there.'],
  [['apple'], 'You sign in with Apple. Your password and email are managed there.'],
  [['google', 'apple'], 'You sign in with Google and Apple. Your password and email are managed there.'],
] as const)('a %j account gets a line instead of the changes', async (providers, line) => {
  mockedLoad.mockResolvedValue({ ...EMAIL, hasPassword: false, providers: [...providers] });
  await render(<SecuritySection />);

  expect(await screen.findByText(line)).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Change password' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Change email' })).toBeNull();
});

test('an email account that also linked Google keeps both changes', async () => {
  mockedLoad.mockResolvedValue({ ...EMAIL, providers: ['google'] });
  await render(<SecuritySection />);
  expect(await screen.findByRole('button', { name: 'Change password' })).toBeOnTheScreen();
});

test('a change waiting for its code says so and leads back to it', async () => {
  mockedLoad.mockResolvedValue({ ...EMAIL, pendingEmail: 'new@example.com' });
  await render(<SecuritySection />);

  expect(await screen.findByText('Waiting for you to confirm new@example.com.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm your new email' }));
  expect(router.push).toHaveBeenLastCalledWith('/change-email');
});
