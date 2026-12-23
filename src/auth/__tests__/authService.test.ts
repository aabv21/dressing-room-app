import * as AppleAuthentication from 'expo-apple-authentication';

import { AuthError, AuthRetryableFetchError } from '@supabase/supabase-js';

// A literal object, not an outer-scope variable: this project's Jest config runs in native ESM
// mode, where `jest.mock()` factories are not hoisted the way Babel's CJS jest-hoist plugin would
// (confirmed directly — a factory referencing an outer `const` here silently resolves `supabase`
// to `undefined`). Import `supabase` from '../../lib/supabase' below to get this same mocked object.
jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { signUp: jest.fn(() => Promise.resolve({ data: { session: { access_token: 'tok' } }, error: null })) },
  },
}));

jest.mock('../nonce', () => ({
  createNonce: jest.fn(() => Promise.resolve({ raw: 'raw-nonce', hashed: 'hashed-nonce' })),
}));

jest.mock('expo-apple-authentication', () => ({
  signInAsync: jest.fn(),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: { signIn: jest.fn(), configure: jest.fn() },
}));

import {
  claimSignUpPassword,
  confirmPasswordReset,
  requestPasswordReset,
  resendSignUpCode,
  signInWithApple,
  signInWithEmail,
  signOut,
  signUpWithEmail,
  startSession,
  verifySignUpCode,
} from '../authService';
import type { Client } from '../authService';
import { supabase as mockedDefaultClient } from '../../lib/supabase';

type FakeAuth = {
  signUp: jest.Mock;
  signInWithPassword: jest.Mock;
  signOut: jest.Mock;
  resetPasswordForEmail: jest.Mock;
  verifyOtp: jest.Mock;
  resend: jest.Mock;
  updateUser: jest.Mock;
  setSession: jest.Mock;
  signInWithIdToken: jest.Mock;
};

/**
 * A minimal fake covering only the `auth` surface `authService` touches. Kept as a plain
 * `{ auth: FakeAuth }` (not cast to the real `SupabaseClient` type) so `jest.Mock` assertions like
 * `toHaveBeenCalledWith` stay plain function checks instead of tripping
 * `@typescript-eslint/unbound-method` on supabase-js's real (bound) method signatures; call sites
 * that need the `Client` shape cast narrowly at the call, not on this shared fake.
 */
function fakeClient(): { auth: FakeAuth } {
  return {
    auth: {
      signUp: jest.fn(() => Promise.resolve({ data: { session: { access_token: 'tok' } }, error: null })),
      signInWithPassword: jest.fn(() => Promise.resolve({ data: {}, error: null })),
      signOut: jest.fn(() => Promise.resolve({ error: null })),
      resetPasswordForEmail: jest.fn(() => Promise.resolve({ data: {}, error: null })),
      verifyOtp: jest.fn(() => Promise.resolve({ data: {}, error: null })),
      resend: jest.fn(() => Promise.resolve({ data: {}, error: null })),
      setSession: jest.fn(() => Promise.resolve({ data: {}, error: null })),
      updateUser: jest.fn(() => Promise.resolve({ data: {}, error: null })),
      signInWithIdToken: jest.fn(() => Promise.resolve({ data: {}, error: null })),
    },
  };
}

function asClient(fake: { auth: FakeAuth }): Client {
  return fake as unknown as Client;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('signUpWithEmail', () => {
  test('forwards email and password and resolves ok with needsConfirmation false when a session comes back', async () => {
    const client = fakeClient();

    const result = await signUpWithEmail('new@example.com', 'hunter22', asClient(client));

    expect(client.auth.signUp).toHaveBeenCalledWith({ email: 'new@example.com', password: 'hunter22' });
    expect(result).toEqual({ ok: true, needsConfirmation: false });
  });

  test('resolves needsConfirmation true when sign-up returns no session (confirmations on)', async () => {
    const client = fakeClient();
    client.auth.signUp.mockResolvedValue({ data: { session: null }, error: null });

    const result = await signUpWithEmail('new@example.com', 'hunter22', asClient(client));

    expect(result).toEqual({ ok: true, needsConfirmation: true });
  });

  test('maps a signup error through toAuthErrorKey', async () => {
    const client = fakeClient();
    client.auth.signUp.mockResolvedValue({
      data: { session: null },
      error: new AuthError('already registered', 422, 'user_already_exists'),
    });

    const result = await signUpWithEmail('taken@example.com', 'hunter22', asClient(client));

    expect(result).toEqual({ ok: false, error: 'auth.error.emailInUse' });
  });

  test('falls back to the (mocked) lib/supabase client when none is passed', async () => {
    const result = await signUpWithEmail('default-client@example.com', 'hunter22');

    // eslint-disable-next-line @typescript-eslint/unbound-method -- a jest.fn() mock, not a real bound method
    expect(mockedDefaultClient.auth.signUp).toHaveBeenCalledWith({
      email: 'default-client@example.com',
      password: 'hunter22',
    });
    expect(result).toEqual({ ok: true, needsConfirmation: false });
  });
});

describe('signInWithEmail', () => {
  test('forwards email and password and resolves ok', async () => {
    const client = fakeClient();

    const result = await signInWithEmail('user@example.com', 'hunter22', asClient(client));

    expect(client.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'hunter22',
    });
    expect(result).toEqual({ ok: true });
  });

  test('an account that never confirmed its address answers emailNotConfirmed', async () => {
    const client = fakeClient();
    client.auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: new AuthError('Email not confirmed', 400, 'email_not_confirmed'),
    });

    expect(await signInWithEmail('new@example.com', 'hunter22', asClient(client))).toEqual({
      ok: false,
      error: 'auth.error.emailNotConfirmed',
    });
  });

  test('maps an invalid-credentials error', async () => {
    const client = fakeClient();
    client.auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: new AuthError('invalid', 400, 'invalid_credentials'),
    });

    const result = await signInWithEmail('user@example.com', 'wrong', asClient(client));

    expect(result).toEqual({ ok: false, error: 'auth.error.invalidCredentials' });
  });
});

describe('the captcha token', () => {
  const TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

  test('sign-up sends it in options, and only when there is one', async () => {
    const client = fakeClient();
    await signUpWithEmail('new@example.com', 'hunter22', asClient(client), TOKEN);
    await signUpWithEmail('new@example.com', 'hunter22', asClient(client), undefined);

    expect(client.auth.signUp).toHaveBeenNthCalledWith(1, { email: 'new@example.com', password: 'hunter22', options: { captchaToken: TOKEN } });
    expect(client.auth.signUp).toHaveBeenNthCalledWith(2, { email: 'new@example.com', password: 'hunter22' });
  });

  test('a password sign-in sends it in options, and only when there is one', async () => {
    const client = fakeClient();
    await signInWithEmail('user@example.com', 'hunter22', asClient(client), TOKEN);
    await signInWithEmail('user@example.com', 'hunter22', asClient(client));

    expect(client.auth.signInWithPassword).toHaveBeenNthCalledWith(1, {
      email: 'user@example.com',
      password: 'hunter22',
      options: { captchaToken: TOKEN },
    });
    expect(client.auth.signInWithPassword).toHaveBeenNthCalledWith(2, { email: 'user@example.com', password: 'hunter22' });
  });

  test('a reset code request sends it as an option, and only when there is one', async () => {
    const client = fakeClient();
    await requestPasswordReset('user@example.com', asClient(client), TOKEN);
    await requestPasswordReset('user@example.com', asClient(client));

    expect(client.auth.resetPasswordForEmail).toHaveBeenNthCalledWith(1, 'user@example.com', { captchaToken: TOKEN });
    expect(client.auth.resetPasswordForEmail).toHaveBeenNthCalledWith(2, 'user@example.com');
  });

  test('a refused or missing token comes back as auth.error.captcha from each call', async () => {
    const refusal = new AuthError('captcha protection: request disallowed (no captcha_token found)', 400, 'captcha_failed');
    const client = fakeClient();
    client.auth.signUp.mockResolvedValue({ data: { session: null }, error: refusal });
    client.auth.signInWithPassword.mockResolvedValue({ data: {}, error: refusal });
    client.auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: refusal });

    expect(await signUpWithEmail('new@example.com', 'hunter22', asClient(client))).toEqual({ ok: false, error: 'auth.error.captcha' });
    expect(await signInWithEmail('user@example.com', 'hunter22', asClient(client))).toEqual({ ok: false, error: 'auth.error.captcha' });
    expect(await requestPasswordReset('user@example.com', asClient(client))).toEqual({ ok: false, error: 'auth.error.captcha' });
  });
});

describe('signOut', () => {
  test('calls signOut and resolves ok', async () => {
    const client = fakeClient();

    const result = await signOut(asClient(client));

    expect(client.auth.signOut).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ ok: true });
  });

  test('offline, falls back to a local sign-out so the device still signs out', async () => {
    const client = fakeClient();
    client.auth.signOut
      .mockResolvedValueOnce({ error: new AuthRetryableFetchError('fetch failed', 0) })
      .mockResolvedValueOnce({ error: null });

    const result = await signOut(asClient(client));

    expect(client.auth.signOut).toHaveBeenNthCalledWith(2, { scope: 'local' });
    expect(result).toEqual({ ok: true });
  });

  test('a thrown network error also falls back to the local sign-out', async () => {
    const client = fakeClient();
    client.auth.signOut.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce({ error: null });

    const result = await signOut(asClient(client));

    expect(client.auth.signOut).toHaveBeenNthCalledWith(2, { scope: 'local' });
    expect(result).toEqual({ ok: true });
  });

  test('surfaces the error when the local fallback fails too', async () => {
    const client = fakeClient();
    client.auth.signOut
      .mockResolvedValueOnce({ error: new AuthRetryableFetchError('fetch failed', 0) })
      .mockResolvedValueOnce({ error: new AuthError('storage failed', 500, 'unexpected_failure') });

    const result = await signOut(asClient(client));

    expect(result).toEqual({ ok: false, error: 'auth.error.unknown' });
  });

  test('when the local fallback also fails offline, clears the stored session and signs out locally again', async () => {
    const client = fakeClient();
    client.auth.signOut
      .mockResolvedValueOnce({ error: new AuthRetryableFetchError('fetch failed', 0) })
      .mockResolvedValueOnce({ error: new AuthRetryableFetchError('fetch failed', 0) })
      .mockResolvedValueOnce({ error: null });
    const clearStoredAuth = jest.fn();

    const result = await signOut(asClient(client), clearStoredAuth);

    expect(result).toEqual({ ok: true });
    expect(clearStoredAuth).toHaveBeenCalledTimes(1);
    expect(client.auth.signOut).toHaveBeenCalledTimes(3);
    expect(client.auth.signOut).toHaveBeenNthCalledWith(3, { scope: 'local' });
    expect(clearStoredAuth.mock.invocationCallOrder[0]).toBeLessThan(client.auth.signOut.mock.invocationCallOrder[2] ?? 0);
  });

  test('a non-network local failure does not clear storage', async () => {
    const client = fakeClient();
    client.auth.signOut
      .mockResolvedValueOnce({ error: new AuthRetryableFetchError('fetch failed', 0) })
      .mockResolvedValueOnce({ error: new AuthError('storage failed', 500, 'unexpected_failure') });
    const clearStoredAuth = jest.fn();

    await signOut(asClient(client), clearStoredAuth);

    expect(clearStoredAuth).not.toHaveBeenCalled();
  });

  test('surfaces a non-network failure without retrying', async () => {
    const client = fakeClient();
    client.auth.signOut.mockResolvedValueOnce({ error: new AuthError('rate limited', 429, 'over_request_rate_limit') });

    const result = await signOut(asClient(client));

    expect(client.auth.signOut).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ ok: false, error: 'auth.error.rateLimited' });
  });
});

describe('requestPasswordReset', () => {
  test('forwards the email and resolves ok', async () => {
    const client = fakeClient();

    const result = await requestPasswordReset('user@example.com', asClient(client));

    expect(client.auth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com');
    expect(result).toEqual({ ok: true });
  });

  test('resolves ok even when the email has no account, so the response never reveals that', async () => {
    const client = fakeClient();
    client.auth.resetPasswordForEmail.mockResolvedValue({
      data: {},
      error: new AuthError('user not found', 400, 'user_not_found'),
    });

    const result = await requestPasswordReset('unknown@example.com', asClient(client));

    expect(result).toEqual({ ok: true });
  });

  test("resolves ok inside the address's resend window: a code went out moments ago", async () => {
    const client = fakeClient();
    client.auth.resetPasswordForEmail.mockResolvedValue({
      data: {},
      // GoTrue's wording for the per-address window (`[auth.email].max_frequency`).
      error: new AuthError('For security purposes, you can only request this after 42 seconds.', 429, 'over_email_send_rate_limit'),
    });

    const result = await requestPasswordReset('user@example.com', asClient(client));

    expect(result).toEqual({ ok: true });
  });

  test('says too many codes at the hourly email cap, which sends nothing', async () => {
    const client = fakeClient();
    client.auth.resetPasswordForEmail.mockResolvedValue({
      data: {},
      // GoTrue's wording for the project-wide cap (`[auth.rate_limit].email_sent`), same code.
      error: new AuthError('email rate limit exceeded', 429, 'over_email_send_rate_limit'),
    });

    const result = await requestPasswordReset('user@example.com', asClient(client));

    expect(result).toEqual({ ok: false, error: 'auth.error.tooManyCodes' });
  });

  test('an email rate limit worded some other way says too many codes rather than "sent"', async () => {
    const client = fakeClient();
    client.auth.resetPasswordForEmail.mockResolvedValue({
      data: {},
      error: new AuthError('slow down', 429, 'over_email_send_rate_limit'),
    });

    const result = await requestPasswordReset('user@example.com', asClient(client));

    expect(result).toEqual({ ok: false, error: 'auth.error.tooManyCodes' });
  });

  test('still surfaces a real failure, e.g. a request rate limit', async () => {
    const client = fakeClient();
    client.auth.resetPasswordForEmail.mockResolvedValue({
      data: {},
      error: new AuthError('slow down', 429, 'over_request_rate_limit'),
    });

    const result = await requestPasswordReset('user@example.com', asClient(client));

    expect(result).toEqual({ ok: false, error: 'auth.error.rateLimited' });
  });
});

const SESSION = { access_token: 'access', refresh_token: 'refresh', user: { id: 'user-1' } };

describe('verifySignUpCode', () => {
  test('checks the code as an email OTP on the verifier and hands back its session, nothing else', async () => {
    const verifier = fakeClient();
    verifier.auth.verifyOtp.mockResolvedValue({ data: { session: SESSION, user: SESSION.user }, error: null });

    expect(await verifySignUpCode('new@example.com', '123456', asClient(verifier))).toEqual({ ok: true, session: SESSION });
    expect(verifier.auth.verifyOtp).toHaveBeenCalledWith({ email: 'new@example.com', token: '123456', type: 'email' });
  });

  test('a wrong or expired code answers invalidCode', async () => {
    const verifier = fakeClient();
    verifier.auth.verifyOtp.mockResolvedValue({ data: {}, error: new AuthError('Token has expired or is invalid', 403, 'otp_expired') });

    expect(await verifySignUpCode('new@example.com', '000000', asClient(verifier))).toEqual({ ok: false, error: 'auth.error.invalidCode' });
  });

  test('an answer without a session is an unknown failure, never a sign-in', async () => {
    const verifier = fakeClient();
    verifier.auth.verifyOtp.mockResolvedValue({ data: { session: null, user: null }, error: null });

    expect(await verifySignUpCode('new@example.com', '123456', asClient(verifier))).toEqual({ ok: false, error: 'auth.error.unknown' });
  });
});

describe('claimSignUpPassword', () => {
  test("makes the password typed at sign-up the account's, on the verifier's session", async () => {
    const verifier = fakeClient();

    expect(await claimSignUpPassword('VictimPassword1!', asClient(verifier))).toEqual({ ok: true });
    expect(verifier.auth.updateUser).toHaveBeenCalledWith({ password: 'VictimPassword1!' });
  });

  test('the same password again is already claimed', async () => {
    const verifier = fakeClient();
    verifier.auth.updateUser.mockResolvedValue({ data: {}, error: new AuthError('same', 422, 'same_password') });

    expect(await claimSignUpPassword('Password123!', asClient(verifier))).toEqual({ ok: true });
  });

  test('any other failure comes back', async () => {
    const verifier = fakeClient();
    verifier.auth.updateUser.mockResolvedValue({ data: {}, error: new AuthRetryableFetchError('Failed to fetch', 0) });

    expect(await claimSignUpPassword('Password123!', asClient(verifier))).toEqual({ ok: false, error: 'auth.error.network' });
  });
});

describe('startSession', () => {
  test("hands the verified session's tokens to the app's client", async () => {
    const client = fakeClient();

    expect(await startSession(SESSION as never, asClient(client))).toEqual({ ok: true });
    expect(client.auth.setSession).toHaveBeenCalledWith({ access_token: 'access', refresh_token: 'refresh' });
  });

  test('a failure comes back', async () => {
    const client = fakeClient();
    client.auth.setSession.mockResolvedValue({ data: {}, error: new AuthRetryableFetchError('Failed to fetch', 0) });

    expect(await startSession(SESSION as never, asClient(client))).toEqual({ ok: false, error: 'auth.error.network' });
  });
});

describe('resendSignUpCode', () => {
  test("asks Auth for a new sign-up code for the address", async () => {
    const client = fakeClient();

    expect(await resendSignUpCode('new@example.com', asClient(client))).toEqual({ ok: true });
    expect(client.auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'new@example.com' });
  });

  test('sends the check\'s token in options, and only when there is one', async () => {
    const client = fakeClient();
    await resendSignUpCode('new@example.com', asClient(client), 'XXXX.DUMMY.TOKEN.XXXX');

    expect(client.auth.resend).toHaveBeenCalledWith({
      type: 'signup',
      email: 'new@example.com',
      options: { captchaToken: 'XXXX.DUMMY.TOKEN.XXXX' },
    });
  });

  test('a refused token answers captcha, and a network failure network', async () => {
    const client = fakeClient();
    client.auth.resend.mockResolvedValueOnce({ data: {}, error: new AuthError('captcha protection: request disallowed', 400, 'captcha_failed') });
    client.auth.resend.mockResolvedValueOnce({ data: {}, error: new AuthRetryableFetchError('Failed to fetch', 0) });

    expect(await resendSignUpCode('new@example.com', asClient(client))).toEqual({ ok: false, error: 'auth.error.captcha' });
    expect(await resendSignUpCode('new@example.com', asClient(client))).toEqual({ ok: false, error: 'auth.error.network' });
  });
});

describe('confirmPasswordReset', () => {
  test('verifies the recovery code then updates the password', async () => {
    const client = fakeClient();

    const result = await confirmPasswordReset('user@example.com', '123456', 'newPassword1', asClient(client));

    expect(client.auth.verifyOtp).toHaveBeenCalledWith({
      email: 'user@example.com',
      token: '123456',
      type: 'recovery',
    });
    expect(client.auth.updateUser).toHaveBeenCalledWith({ password: 'newPassword1' });
    expect(result).toEqual({ ok: true });
  });

  test('never calls updateUser when verifyOtp fails', async () => {
    const client = fakeClient();
    client.auth.verifyOtp.mockResolvedValue({
      data: {},
      error: new AuthError('expired', 400, 'otp_expired'),
    });

    const result = await confirmPasswordReset('user@example.com', '000000', 'newPassword1', asClient(client));

    expect(client.auth.updateUser).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: 'auth.error.invalidCode' });
  });

  test('maps an updateUser failure after a successful verify', async () => {
    const client = fakeClient();
    client.auth.updateUser.mockResolvedValue({
      data: {},
      error: new AuthError('too weak', 422, 'weak_password'),
    });

    const result = await confirmPasswordReset('user@example.com', '123456', 'weak', asClient(client));

    expect(result).toEqual({ ok: false, error: 'auth.error.weakPassword' });
  });

  test('signs out locally when updateUser fails after a successful verify', async () => {
    const client = fakeClient();
    client.auth.updateUser.mockResolvedValue({
      data: {},
      error: new AuthError('too weak', 422, 'weak_password'),
    });

    await confirmPasswordReset('user@example.com', '123456', 'weak', asClient(client));

    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  test('does not sign out when verifyOtp itself fails (no recovery session was ever established)', async () => {
    const client = fakeClient();
    client.auth.verifyOtp.mockResolvedValue({
      data: {},
      error: new AuthError('expired', 400, 'otp_expired'),
    });

    await confirmPasswordReset('user@example.com', '000000', 'newPassword1', asClient(client));

    expect(client.auth.signOut).not.toHaveBeenCalled();
  });
});

describe('signInWithApple', () => {
  test('uses the hashed nonce with Apple and the raw nonce with signInWithIdToken', async () => {
    const client = fakeClient();
    (AppleAuthentication.signInAsync as jest.Mock).mockResolvedValue({
      identityToken: 'apple-id-token',
      user: 'apple-user',
      email: 'apple@example.com',
      fullName: null,
      state: null,
      realUserStatus: 0,
      authorizationCode: null,
    });

    const result = await signInWithApple(asClient(client));

    expect(AppleAuthentication.signInAsync).toHaveBeenCalledWith({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: 'hashed-nonce',
    });
    expect(client.auth.signInWithIdToken).toHaveBeenCalledWith({
      provider: 'apple',
      token: 'apple-id-token',
      nonce: 'raw-nonce',
    });
    expect(result).toEqual({ ok: true });
  });

  describe('sending the authorization code to apple-token', () => {
    function mockAppleCredential(authorizationCode: string | null): void {
      (AppleAuthentication.signInAsync as jest.Mock).mockResolvedValue({
        identityToken: 'apple-id-token',
        user: 'apple-user',
        email: null,
        fullName: null,
        state: null,
        realUserStatus: 0,
        authorizationCode,
      });
    }

    /** `fakeClient` plus the `functions.invoke` surface, answering with `invoke`. */
    function clientWithFunctions(invoke: jest.Mock): { auth: FakeAuth; functions: { invoke: jest.Mock } } {
      return { ...fakeClient(), functions: { invoke } };
    }

    let infoSpy: jest.SpyInstance;

    beforeEach(() => {
      infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    });

    afterEach(() => {
      infoSpy.mockRestore();
    });

    const flush = () => new Promise((resolve) => setImmediate(resolve));
    const logged = (): string => infoSpy.mock.calls.map((args: unknown[]) => args.map(String).join(' ')).join('\n');

    test('invokes apple-token with the code after a successful sign-in, logging only the outcome', async () => {
      mockAppleCredential('apple-auth-code');
      const invoke = jest.fn(() => Promise.resolve({ data: { outcome: 'stored' }, error: null }));
      const client = clientWithFunctions(invoke);

      const result = await signInWithApple(client as unknown as Client);
      await flush();

      expect(result).toEqual({ ok: true });
      expect(invoke).toHaveBeenCalledTimes(1);
      expect(invoke).toHaveBeenCalledWith('apple-token', { body: { code: 'apple-auth-code' } });
      expect(logged()).toContain('stored');
      expect(logged()).not.toContain('apple-auth-code');
    });

    test('never waits for apple-token: sign-in resolves while the call is still pending', async () => {
      mockAppleCredential('apple-auth-code');
      const invoke = jest.fn(() => new Promise(() => undefined));
      const client = clientWithFunctions(invoke);

      await expect(signInWithApple(client as unknown as Client)).resolves.toEqual({ ok: true });
      expect(invoke).toHaveBeenCalledTimes(1);
    });

    test.each([
      ['rejects', () => Promise.reject(new Error('network down apple-auth-code'))],
      ['answers an error', () => Promise.resolve({ data: null, error: new Error('FunctionsHttpError apple-auth-code') })],
      ['throws synchronously', () => {
        throw new Error('boom apple-auth-code');
      }],
    ])('a call that %s leaves the sign-in successful and logs no code', async (_name, impl) => {
      mockAppleCredential('apple-auth-code');
      const client = clientWithFunctions(jest.fn(impl));

      await expect(signInWithApple(client as unknown as Client)).resolves.toEqual({ ok: true });
      await flush();

      expect(logged()).toContain('failed');
      expect(logged()).not.toContain('apple-auth-code');
    });

    test('is not invoked without a code, or when the sign-in itself fails', async () => {
      mockAppleCredential(null);
      const invoke = jest.fn(() => Promise.resolve({ data: { outcome: 'stored' }, error: null }));
      const withoutCode = clientWithFunctions(invoke);
      await signInWithApple(withoutCode as unknown as Client);

      mockAppleCredential('apple-auth-code');
      const failing = clientWithFunctions(invoke);
      failing.auth.signInWithIdToken.mockResolvedValue({ data: {}, error: new AuthError('Invalid id token', 400) });
      const result = await signInWithApple(failing as unknown as Client);

      expect(result.ok).toBe(false);
      expect(invoke).not.toHaveBeenCalled();
    });
  });

  test('maps the cancel code to cancelled', async () => {
    const client = fakeClient();
    (AppleAuthentication.signInAsync as jest.Mock).mockRejectedValue(
      Object.assign(new Error('cancelled'), { code: 'ERR_REQUEST_CANCELED' }),
    );

    const result = await signInWithApple(asClient(client));

    expect(client.auth.signInWithIdToken).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: 'auth.error.cancelled' });
  });
});

describe('signInWithGoogle', () => {
  // `socialAuth` configures GoogleSignin once per process, so each test loads a fresh copy of it
  // (and of the mocked library it configures).
  let signInWithGoogle: typeof import('../socialAuth').signInWithGoogle;
  let GoogleSignin: { signIn: jest.Mock; configure: jest.Mock };

  // Mutates `process.env` in place (not `process.env = {...}`) because Expo's babel preset
  // rewrites `process.env.EXPO_PUBLIC_*` reads in non-production builds to go through
  // `expo/virtual/env`'s `export const env = process.env` — a reference captured once. Reassigning
  // `process.env` to a new object would leave that reference pointing at the old one, so these
  // tests' env changes would never be visible to `socialAuth.ts`.
  beforeEach(() => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'web-client-id';
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = 'ios-client-id';
    jest.isolateModules(() => {
      /* eslint-disable @typescript-eslint/no-require-imports -- a fresh module registry per test, see above */
      ({ signInWithGoogle } = require('../socialAuth') as typeof import('../socialAuth'));
      ({ GoogleSignin } = require('@react-native-google-signin/google-signin') as { GoogleSignin: typeof GoogleSignin });
      /* eslint-enable @typescript-eslint/no-require-imports */
    });
  });

  afterEach(() => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  });

  function mockSuccess(): void {
    GoogleSignin.signIn.mockResolvedValue({
      type: 'success',
      data: {
        idToken: 'google-id-token',
        user: { id: '1', email: 'g@example.com', name: null, photo: null, familyName: null, givenName: null },
        scopes: [],
        serverAuthCode: null,
      },
    });
  }

  test('forwards the Google id token to signInWithIdToken with no nonce', async () => {
    const client = fakeClient();
    mockSuccess();

    const result = await signInWithGoogle(asClient(client));

    expect(client.auth.signInWithIdToken).toHaveBeenCalledWith({
      provider: 'google',
      token: 'google-id-token',
    });
    const [[call]] = client.auth.signInWithIdToken.mock.calls as [[Record<string, unknown>]];
    expect(call).not.toHaveProperty('nonce');
    expect(result).toEqual({ ok: true });
  });

  test('maps a cancelled Google sign-in to cancelled without calling signInWithIdToken', async () => {
    const client = fakeClient();
    GoogleSignin.signIn.mockResolvedValue({ type: 'cancelled', data: null });

    const result = await signInWithGoogle(asClient(client));

    expect(client.auth.signInWithIdToken).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: 'auth.error.cancelled' });
  });

  test('configures GoogleSignin with the public client IDs exactly once across calls', async () => {
    const client = fakeClient();
    mockSuccess();

    await signInWithGoogle(asClient(client));
    await signInWithGoogle(asClient(client));

    expect(GoogleSignin.configure).toHaveBeenCalledTimes(1);
    expect(GoogleSignin.configure).toHaveBeenCalledWith({
      webClientId: 'web-client-id',
      iosClientId: 'ios-client-id',
    });
  });

  test('resolves auth.error.unknown and warns when the web client id is missing', async () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    const client = fakeClient();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const result = await signInWithGoogle(asClient(client));

    expect(result).toEqual({ ok: false, error: 'auth.error.unknown' });
    expect(GoogleSignin.signIn).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test('resolves auth.error.unknown and warns when the iOS client id is missing', async () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    const client = fakeClient();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const result = await signInWithGoogle(asClient(client));

    expect(result).toEqual({ ok: false, error: 'auth.error.unknown' });
    expect(GoogleSignin.signIn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  test('treats an empty or whitespace-only client id as missing', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = '   ';
    const client = fakeClient();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const result = await signInWithGoogle(asClient(client));

    expect(result).toEqual({ ok: false, error: 'auth.error.unknown' });
    expect(GoogleSignin.signIn).not.toHaveBeenCalled();
    expect(GoogleSignin.configure).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  test('treats the .env.example placeholder values as missing', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'replace-with-google-web-client-id';
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = 'replace-with-google-ios-client-id';
    const client = fakeClient();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const result = await signInWithGoogle(asClient(client));

    expect(result).toEqual({ ok: false, error: 'auth.error.unknown' });
    expect(GoogleSignin.signIn).not.toHaveBeenCalled();
    expect(GoogleSignin.configure).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
