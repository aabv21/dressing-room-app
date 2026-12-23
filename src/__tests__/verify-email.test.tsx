import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

// Rendered alone, so `expo-router` is mocked; which group the guard shows after the code is
// auth-guards.test.tsx's job. Every mock factory is literal (native ESM mode doesn't hoist).
jest.mock('../auth/authService', () => ({
  newSignUpVerifier: jest.fn(() => ({ verifier: true })),
  verifySignUpCode: jest.fn(),
  claimSignUpPassword: jest.fn(),
  startSession: jest.fn(),
  resendSignUpCode: jest.fn(),
}));

// A link's params must change nothing: the screen reads only what this phone handed it.
jest.mock('expo-router', () => ({
  Redirect: jest.fn(() => null),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(() => ({ email: 'attacker@example.com', from: 'signin' })),
}));

// The sign-in check reads `public_app_config()`: no site key unless a test sets one.
jest.mock('../lib/publicAppConfig', () => jest.requireActual<typeof import('../test/publicAppConfigMock')>('../test/publicAppConfigMock'));
jest.mock('react-native-reanimated', () => jest.requireActual<typeof import('../test/reanimatedMock')>('../test/reanimatedMock'));

import { Redirect, router } from 'expo-router';

import VerifyEmailScreen from '../app/(auth)/verify-email';
import { claimSignUpPassword, newSignUpVerifier, resendSignUpCode, startSession, verifySignUpCode } from '../auth/authService';
import { clearCodeScreenHandoff, handOffToCodeScreen, readCodeScreenHandoff } from '../auth/signUpHandoff';
import { fetchPublicAppConfig, type PublicAppConfig } from '../lib/publicAppConfig';

const mockedVerify = jest.mocked(verifySignUpCode);
const mockedClaim = jest.mocked(claimSignUpPassword);
const mockedStart = jest.mocked(startSession);
const mockedResend = jest.mocked(resendSignUpCode);
const EMAIL = 'new@example.com';
const PASSWORD = 'Password123!';
const SESSION = { access_token: 'access', refresh_token: 'refresh' } as never;

function openedFrom(from: 'signup' | 'signin'): void {
  handOffToCodeScreen(from === 'signup' ? { email: EMAIL, from, password: PASSWORD } : { email: EMAIL, from });
}

async function enterCode(code: string): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText('Code'), code);
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm email' }));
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
  clearCodeScreenHandoff();
  mockedVerify.mockResolvedValue({ ok: true, session: SESSION });
  mockedClaim.mockResolvedValue({ ok: true });
  mockedStart.mockResolvedValue({ ok: true });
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

  test('6 digits: the code on a verifier of its own, the password typed at sign-up made the account\'s, then the session handed over', async () => {
    openedFrom('signup');
    await render(<VerifyEmailScreen />);

    await enterCode('123456');

    await waitFor(() => {
      expect(mockedStart).toHaveBeenCalledWith(SESSION);
    });
    const verifier = jest.mocked(newSignUpVerifier).mock.results[0]?.value as unknown;
    expect(mockedVerify).toHaveBeenCalledWith(EMAIL, '123456', verifier);
    expect(mockedClaim).toHaveBeenCalledWith(PASSWORD, verifier);
    // The password is the account's before anything signs in.
    expect(mockedClaim.mock.invocationCallOrder[0]).toBeLessThan(mockedStart.mock.invocationCallOrder[0] ?? 0);
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  test("a password that couldn't be saved: nothing signs in yet, Try again claims it again, then the session starts", async () => {
    openedFrom('signup');
    mockedClaim.mockResolvedValueOnce({ ok: false, error: 'auth.error.network' });
    await render(<VerifyEmailScreen />);

    await enterCode('123456');

    expect(
      await screen.findByText("Your email is confirmed, but your password couldn't be saved. Try again, or continue and set a new one in Profile."),
    ).toBeOnTheScreen();
    expect(mockedStart).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(mockedStart).toHaveBeenCalledWith(SESSION);
    });
    expect(mockedClaim).toHaveBeenCalledTimes(2);
    expect(mockedVerify).toHaveBeenCalledTimes(1);
  });

  test('…or Continue signs in without it', async () => {
    openedFrom('signup');
    mockedClaim.mockResolvedValue({ ok: false, error: 'auth.error.network' });
    await render(<VerifyEmailScreen />);

    await enterCode('123456');
    await fireEvent.press(await screen.findByRole('button', { name: 'Continue' }));

    await waitFor(() => {
      expect(mockedStart).toHaveBeenCalledWith(SESSION);
    });
    expect(mockedClaim).toHaveBeenCalledTimes(1);
  });
});

describe('the code', () => {
  test('anything but 6 digits is refused before a request', async () => {
    openedFrom('signup');
    await render(<VerifyEmailScreen />);

    await enterCode('12345');

    expect(await screen.findByText('Enter the 6-digit code.')).toBeOnTheScreen();
    expect(mockedVerify).not.toHaveBeenCalled();
  });

  test('a wrong or expired code says so under the field, and nothing else happens', async () => {
    openedFrom('signup');
    mockedVerify.mockResolvedValue({ ok: false, error: 'auth.error.invalidCode' });
    await render(<VerifyEmailScreen />);

    await enterCode('000000');

    expect(await screen.findByText('That code is wrong or expired.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Confirm email' })).toBeEnabled();
    expect(mockedClaim).not.toHaveBeenCalled();
    expect(mockedStart).not.toHaveBeenCalled();
  });

  test('a session that fails to start says so, and Try again starts it without the spent code', async () => {
    openedFrom('signin');
    mockedStart.mockResolvedValueOnce({ ok: false, error: 'auth.error.network' });
    await render(<VerifyEmailScreen />);

    await enterCode('123456');

    expect(await screen.findByText("Couldn't connect. Check your internet and try again.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(mockedStart).toHaveBeenCalledTimes(2);
    });
    expect(mockedVerify).toHaveBeenCalledTimes(1);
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

  test('the code signs in with no password change: the password typed at sign-in is already the account\'s', async () => {
    openedFrom('signin');
    await render(<VerifyEmailScreen />);

    await enterCode('123456');

    await waitFor(() => {
      expect(mockedStart).toHaveBeenCalledWith(SESSION);
    });
    expect(mockedClaim).not.toHaveBeenCalled();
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
  const ON: PublicAppConfig = { captchaSiteKey: KEY, appleWebSignIn: false, studioPhoto: false, tryOn: false, connector: false, household: false, polls: false };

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

describe('what this phone handed over, and nothing else', () => {
  test("a link's address and kind are ignored: the screen shows the hand-off's", async () => {
    openedFrom('signup');
    await render(<VerifyEmailScreen />);

    expect(screen.queryByText(/attacker@example\.com/)).toBeNull();
    expect(screen.getByText(new RegExp(`If ${EMAIL} is new here`))).toBeOnTheScreen();
  });

  test('the password leaves the hand-off as the screen opens', async () => {
    openedFrom('signup');
    await render(<VerifyEmailScreen />);

    expect(readCodeScreenHandoff()).toBeNull();
  });

  // A link (`dressingroom://verify-email?email=…`) or a cold open: no hand-off, so no screen to type an
  // attacker's code into.
  test('opened with nothing handed over, it goes to Welcome without a request', async () => {
    await render(<VerifyEmailScreen />);

    expect(jest.mocked(Redirect).mock.calls[0]?.[0]).toEqual({ href: '/welcome' });
    expect(screen.queryByLabelText('Code')).toBeNull();
    expect(mockedVerify).not.toHaveBeenCalled();
    expect(mockedResend).not.toHaveBeenCalled();
  });
});
