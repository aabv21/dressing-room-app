import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

// Rendered alone, so `expo-router` is mocked; which group the guard shows after the code is
// auth-guards.test.tsx's job. Every mock factory is literal (native ESM mode doesn't hoist).
jest.mock('../auth/authService', () => ({
  confirmSignUp: jest.fn(),
  resendSignUpCode: jest.fn(),
}));

jest.mock('expo-router', () => ({
  Redirect: jest.fn(() => null),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(() => ({})),
}));

// The sign-in check reads `public_app_config()`: no site key unless a test sets one.
jest.mock('../lib/publicAppConfig', () => jest.requireActual<typeof import('../test/publicAppConfigMock')>('../test/publicAppConfigMock'));
jest.mock('react-native-reanimated', () => jest.requireActual<typeof import('../test/reanimatedMock')>('../test/reanimatedMock'));

import { Redirect, router, useLocalSearchParams } from 'expo-router';

import VerifyEmailScreen from '../app/(auth)/verify-email';
import { confirmSignUp, resendSignUpCode } from '../auth/authService';
import { fetchPublicAppConfig, type PublicAppConfig } from '../lib/publicAppConfig';

const mockedConfirm = jest.mocked(confirmSignUp);
const mockedResend = jest.mocked(resendSignUpCode);
const EMAIL = 'new@example.com';

function openedFrom(from: 'signup' | 'signin', email: string = EMAIL): void {
  jest.mocked(useLocalSearchParams).mockReturnValue({ email, from });
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockedConfirm.mockResolvedValue({ ok: true });
  mockedResend.mockResolvedValue({ ok: true });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('after sign-up', () => {
  test("says a code comes only if the address is new, and offers sign-in for one that isn't", async () => {
    openedFrom('signup');
    await render(<VerifyEmailScreen />);

    expect(screen.getByText(`If ${EMAIL} is new here, a 6-digit code is on its way. Enter it to finish creating your account.`)).toBeOnTheScreen();
    expect(screen.getByText("Can't find it? Check your spam folder.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('link', { name: 'Already have an account? Sign in' }));
    expect(router.replace).toHaveBeenCalledWith('/sign-in');
  });

  test("a new code waits out Auth's 60 s window, counting down", async () => {
    openedFrom('signup');
    await render(<VerifyEmailScreen />);

    expect(screen.getByRole('button', { name: 'Send a new code in 60 s' })).toBeDisabled();
    await advance(59_000);
    expect(screen.getByRole('button', { name: 'Send a new code in 1 s' })).toBeDisabled();
    await advance(1000);
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
  });
});

describe('the code', () => {
  test('anything but 6 digits is refused before a request', async () => {
    openedFrom('signup');
    await render(<VerifyEmailScreen />);

    await fireEvent.changeText(screen.getByLabelText('Code'), '12345');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm email' }));

    expect(await screen.findByText('Enter the 6-digit code.')).toBeOnTheScreen();
    expect(mockedConfirm).not.toHaveBeenCalled();
  });

  test('6 digits confirm the address; the screen leaves the move to onboarding to the guard', async () => {
    openedFrom('signup');
    await render(<VerifyEmailScreen />);

    await fireEvent.changeText(screen.getByLabelText('Code'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm email' }));

    await waitFor(() => {
      expect(mockedConfirm).toHaveBeenCalledWith(EMAIL, '123456');
    });
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  test('a wrong or expired code says so under the field and stays', async () => {
    openedFrom('signup');
    mockedConfirm.mockResolvedValue({ ok: false, error: 'auth.error.invalidCode' });
    await render(<VerifyEmailScreen />);

    await fireEvent.changeText(screen.getByLabelText('Code'), '000000');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm email' }));

    expect(await screen.findByText('That code is wrong or expired.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Confirm email' })).toBeEnabled();
  });
});

describe('after a sign-in that needs the address confirmed', () => {
  test('explains why, offers a new code at once and no sign-in link', async () => {
    openedFrom('signin');
    await render(<VerifyEmailScreen />);

    expect(screen.getByText(`${EMAIL} isn't confirmed yet. Enter the 6-digit code from your sign-up email, or ask for a new one.`)).toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: 'Already have an account? Sign in' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
  });

  test('a new code says one is on its way if still needed, and the wait starts again', async () => {
    openedFrom('signin');
    await render(<VerifyEmailScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));

    expect(await screen.findByText('If this address still needs confirming, a new code is on its way.')).toBeOnTheScreen();
    expect(mockedResend).toHaveBeenCalledWith(EMAIL, undefined, undefined);
    expect(screen.getByRole('button', { name: 'Send a new code in 60 s' })).toBeDisabled();
  });

  test("past the hourly email cap it says so, and the wait doesn't start", async () => {
    openedFrom('signin');
    mockedResend.mockResolvedValue({ ok: false, error: 'auth.error.tooManyEmails' });
    await render(<VerifyEmailScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));

    expect(await screen.findByText('Too many emails sent. Try again in a while.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
  });
});

describe('the sign-in check', () => {
  const KEY = '1x00000000000000000000AA';
  const FROM_PAGE = `https://aabv21.github.io/dressing-room-app/captcha.html?sitekey=${KEY}&theme=light`;
  const ON: PublicAppConfig = { captchaSiteKey: KEY, appleWebSignIn: false, studioPhoto: false, tryOn: false, connector: false, household: false };

  test('a new code waits for the check and sends its token', async () => {
    jest.mocked(fetchPublicAppConfig).mockResolvedValue(ON);
    openedFrom('signin');
    await render(<VerifyEmailScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));
    expect(await screen.findByText('One quick check')).toBeOnTheScreen();
    expect(mockedResend).not.toHaveBeenCalled();
    await fireEvent(await screen.findByTestId('webview'), 'message', {
      nativeEvent: { url: FROM_PAGE, data: JSON.stringify({ type: 'token', token: 'XXXX.DUMMY.TOKEN.XXXX' }) },
    });

    await waitFor(() => {
      expect(mockedResend).toHaveBeenCalledWith(EMAIL, undefined, 'XXXX.DUMMY.TOKEN.XXXX');
    });
  });

  test('closing the check shows nothing', async () => {
    jest.mocked(fetchPublicAppConfig).mockResolvedValue(ON);
    openedFrom('signin');
    await render(<VerifyEmailScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.queryByTestId('webview')).toBeNull();
    });
    expect(mockedResend).not.toHaveBeenCalled();
    expect(screen.queryByText('Sign-in was cancelled.')).toBeNull();
  });
});

test.each([
  ['no address', {}],
  ['a malformed one', { email: 'not-an-email', from: 'signup' }],
  ['several', { email: [EMAIL, 'other@example.com'], from: 'signup' }],
])('opened with %s, it goes to Welcome without a request', async (_case, params) => {
  jest.mocked(useLocalSearchParams).mockReturnValue(params);
  await render(<VerifyEmailScreen />);

  expect(jest.mocked(Redirect).mock.calls[0]?.[0]).toEqual({ href: '/welcome' });
  expect(screen.queryByLabelText('Code')).toBeNull();
  expect(mockedConfirm).not.toHaveBeenCalled();
  expect(mockedResend).not.toHaveBeenCalled();
});
