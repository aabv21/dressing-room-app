// The auth screens wrap `Screen`, which avoids the keyboard itself on Android (`padding`); a
// second avoiding view around it double-counts the keyboard. This file records the behavior of
// every KeyboardAvoidingView rendered, through a partial mock of react-native, and wraps each in a
// `kav-<behavior>` view so a test can see which one holds the anchored button.
import { render, screen, within } from '@testing-library/react-native';
import { Platform } from 'react-native';

const mockBehaviors: unknown[] = [];

jest.mock('react-native', () => {
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  const React = jest.requireActual<typeof import('react')>('react');
  const Real = RN.KeyboardAvoidingView;
  function RecordingKeyboardAvoidingView(props: React.ComponentProps<typeof Real>): React.JSX.Element {
    mockBehaviors.push(props.behavior);
    return React.createElement(RN.View, { testID: `kav-${String(props.behavior)}`, style: { flex: 1 } }, React.createElement(Real, props));
  }
  return new Proxy(RN, {
    get: (target, key, receiver) =>
      key === 'KeyboardAvoidingView' ? RecordingKeyboardAvoidingView : (Reflect.get(target, key, receiver) as unknown),
  });
});

// The auth screens read `public_app_config()` for the sign-in check: no site key here.
jest.mock('../lib/publicAppConfig', () => jest.requireActual<typeof import('../test/publicAppConfigMock')>('../test/publicAppConfigMock'));
jest.mock('react-native-reanimated', () => jest.requireActual<typeof import('../test/reanimatedMock')>('../test/reanimatedMock'));
jest.mock('../auth/authService', () => ({
  signUpWithEmail: jest.fn(),
  signInWithEmail: jest.fn(),
  requestPasswordReset: jest.fn(),
  confirmPasswordReset: jest.fn(),
  newSignUpVerifier: jest.fn(),
  verifySignUpCode: jest.fn(),
  claimSignUpPassword: jest.fn(),
  startSession: jest.fn(),
  resendSignUpCode: jest.fn(),
  signInWithApple: jest.fn(),
  signInWithGoogle: jest.fn(),
  signOut: jest.fn(),
}));

jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
}));

jest.mock('expo-apple-authentication', () => ({
  AppleAuthenticationButton: () => null,
  AppleAuthenticationButtonType: { CONTINUE: 1 },
  AppleAuthenticationButtonStyle: { BLACK: 2 },
}));

import ForgotPasswordScreen from '../app/(auth)/forgot-password';
import SignInScreen from '../app/(auth)/sign-in';
import VerifyEmailScreen from '../app/(auth)/verify-email';
import WelcomeScreen from '../app/(auth)/welcome';
import { handOffToCodeScreen } from '../auth/signUpHandoff';

/** The code screen opens only on what a sign-up on this phone handed it. */
function verifyEmail(): React.JSX.Element {
  handOffToCodeScreen({ email: 'new@example.com', from: 'signup', password: 'Password123!' });
  return <VerifyEmailScreen />;
}

const originalOS = Platform.OS;
afterEach(() => {
  Platform.OS = originalOS;
});

test.each([
  ['Welcome', () => <WelcomeScreen />],
  ['Sign in', () => <SignInScreen />],
  ['Forgot password', () => <ForgotPasswordScreen />],
  ['Verify email', verifyEmail],
])('%s avoids the keyboard once on Android: only Screen sets a behavior', async (_name, ui) => {
  Platform.OS = 'android';
  mockBehaviors.length = 0;
  await render(ui());
  expect(mockBehaviors.length).toBeGreaterThan(0);
  expect([...new Set(mockBehaviors.filter((behavior) => behavior !== undefined))]).toEqual(['padding']);
});

// A field focused, the keyboard up: the anchored button must ride above it, or the user has to hide
// the keyboard first (the Android bug the Maestro flows used to work around).
test.each([
  ['Welcome', 'android', 'Create account', () => <WelcomeScreen />],
  ['Welcome', 'ios', 'Create account', () => <WelcomeScreen />],
  ['Sign in', 'android', 'Sign in', () => <SignInScreen />],
  ['Sign in', 'ios', 'Sign in', () => <SignInScreen />],
  ['Forgot password', 'android', 'Send code', () => <ForgotPasswordScreen />],
  ['Forgot password', 'ios', 'Send code', () => <ForgotPasswordScreen />],
  ['Verify email', 'android', 'Confirm email', verifyEmail],
  ['Verify email', 'ios', 'Confirm email', verifyEmail],
] as const)('%s on %s keeps "%s" inside a padding KeyboardAvoidingView', async (_name, os, cta, ui) => {
  Platform.OS = os;
  await render(ui());
  const holders = screen
    .getAllByTestId('kav-padding')
    .filter((view) => within(view).queryByRole('button', { name: cta }) !== null);
  expect(holders.length).toBeGreaterThan(0);
});
