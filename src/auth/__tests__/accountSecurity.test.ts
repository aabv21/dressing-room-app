// Sign-in and security against a fake client: how the account signs in, a password change with its
// reauthentication code, and an email change applied at once or waiting on its codes.
jest.mock('../../lib/supabase', () => ({ supabase: {} }));

import { AuthError, AuthRetryableFetchError } from '@supabase/supabase-js';

import { changeEmail, changePassword, confirmEmailChange, fetchEmailChangeEnabled, loadSecurityState, sendReauthCode } from '../accountSecurity';

type Client = NonNullable<Parameters<typeof loadSecurityState>[0]>;

type FakeUser = {
  email?: string;
  new_email?: string;
  identities?: { provider: string }[] | undefined;
  app_metadata?: { providers?: string[] };
};

function fakeAuth(auth: Record<string, jest.Mock>): Client {
  return { auth } as unknown as Client;
}

const user = (overrides: FakeUser = {}): FakeUser => ({
  email: 'ana@example.com',
  identities: [{ provider: 'email' }],
  app_metadata: { providers: ['email'] },
  ...overrides,
});

describe('loadSecurityState', () => {
  test.each([
    ['an email account', [{ provider: 'email' }], true, []],
    ['a Google-only account', [{ provider: 'google' }], false, ['google']],
    ['an Apple-only account', [{ provider: 'apple' }], false, ['apple']],
    ['an email account that also linked Google', [{ provider: 'email' }, { provider: 'google' }], true, ['google']],
  ] as const)('%s', async (_label, identities, hasPassword, providers) => {
    const getUser = jest.fn(() => Promise.resolve({ data: { user: user({ identities: [...identities] }) }, error: null }));

    expect(await loadSecurityState(fakeAuth({ getUser }))).toEqual({
      email: 'ana@example.com',
      pendingEmail: null,
      hasPassword,
      providers,
    });
  });

  test('a change waiting on its confirmation shows as pending', async () => {
    const getUser = jest.fn(() => Promise.resolve({ data: { user: user({ new_email: 'new@example.com' }) }, error: null }));
    expect((await loadSecurityState(fakeAuth({ getUser })))?.pendingEmail).toBe('new@example.com');
  });

  test('offline it reads the stored session, without identities from the providers list', async () => {
    const getUser = jest.fn(() => Promise.resolve({ data: { user: null }, error: new AuthRetryableFetchError('offline', 0) }));
    const getSession = jest.fn(() =>
      Promise.resolve({ data: { session: { user: user({ identities: undefined, app_metadata: { providers: ['google'] } }) } }, error: null }),
    );

    expect(await loadSecurityState(fakeAuth({ getUser, getSession }))).toEqual({
      email: 'ana@example.com',
      pendingEmail: null,
      hasPassword: false,
      providers: ['google'],
    });
  });

  test('no user at all is null', async () => {
    const getUser = jest.fn(() => Promise.resolve({ data: { user: null }, error: new AuthError('no session', 401) }));
    const getSession = jest.fn(() => Promise.resolve({ data: { session: null }, error: null }));
    expect(await loadSecurityState(fakeAuth({ getUser, getSession }))).toBeNull();
  });
});

describe('changePassword', () => {
  test('sends the new password', async () => {
    const updateUser = jest.fn(() => Promise.resolve({ data: { user: user() }, error: null }));
    expect(await changePassword('NewPassword1!', null, fakeAuth({ updateUser }))).toEqual({ ok: true });
    expect(updateUser).toHaveBeenCalledWith({ password: 'NewPassword1!' });
  });

  test('with a reauthentication code, sends it as the nonce', async () => {
    const updateUser = jest.fn(() => Promise.resolve({ data: { user: user() }, error: null }));
    await changePassword('NewPassword1!', '123456', fakeAuth({ updateUser }));
    expect(updateUser).toHaveBeenCalledWith({ password: 'NewPassword1!', nonce: '123456' });
  });

  test.each([
    ['reauthentication_needed', 'needsCode'],
    ['reauth_nonce_missing', 'needsCode'],
    ['same_password', 'auth.error.samePassword'],
    ['weak_password', 'auth.error.weakPassword'],
    ['reauthentication_not_valid', 'auth.error.invalidCode'],
  ] as const)('%s answers %s', async (code, expected) => {
    const updateUser = jest.fn(() => Promise.resolve({ data: { user: null }, error: new AuthError('no', 400, code) }));
    expect(await changePassword('NewPassword1!', null, fakeAuth({ updateUser }))).toEqual({ ok: false, error: expected });
  });

  test('offline is a network error', async () => {
    const updateUser = jest.fn(() => Promise.resolve({ data: { user: null }, error: new AuthRetryableFetchError('offline', 0) }));
    expect(await changePassword('NewPassword1!', null, fakeAuth({ updateUser }))).toEqual({ ok: false, error: 'auth.error.network' });
  });
});

describe('sendReauthCode', () => {
  test('asks for a code by email', async () => {
    const reauthenticate = jest.fn(() => Promise.resolve({ data: {}, error: null }));
    expect(await sendReauthCode(fakeAuth({ reauthenticate }))).toEqual({ ok: true });
    expect(reauthenticate).toHaveBeenCalled();
  });

  test('inside the resend window it says to wait a moment; at the hourly cap, too many codes', async () => {
    const windowError = new AuthError('For security purposes, you can only request this after 42 seconds.', 429, 'over_email_send_rate_limit');
    const capError = new AuthError('Email rate limit exceeded', 429, 'over_email_send_rate_limit');
    expect(await sendReauthCode(fakeAuth({ reauthenticate: jest.fn(() => Promise.resolve({ data: {}, error: windowError })) }))).toEqual({
      ok: false,
      error: 'auth.error.rateLimited',
    });
    expect(await sendReauthCode(fakeAuth({ reauthenticate: jest.fn(() => Promise.resolve({ data: {}, error: capError })) }))).toEqual({
      ok: false,
      error: 'auth.error.tooManyCodes',
    });
  });
});

describe('changeEmail', () => {
  test('a project that confirms on its own applies it at once', async () => {
    const updateUser = jest.fn(() => Promise.resolve({ data: { user: user({ email: 'new@example.com' }) }, error: null }));
    expect(await changeEmail('New@Example.com', fakeAuth({ updateUser }))).toEqual({ ok: true, pending: false });
    expect(updateUser).toHaveBeenCalledWith({ email: 'New@Example.com' });
  });

  test('otherwise it waits on the codes', async () => {
    const updateUser = jest.fn(() => Promise.resolve({ data: { user: user({ new_email: 'new@example.com' }) }, error: null }));
    expect(await changeEmail('new@example.com', fakeAuth({ updateUser }))).toEqual({ ok: true, pending: true });
  });

  test.each([
    [new AuthError('A user with this email address has already been registered', 422, 'email_exists'), 'auth.error.emailInUse'],
    [new AuthError('For security purposes, you can only request this after 30 seconds.', 429, 'over_email_send_rate_limit'), 'auth.error.rateLimited'],
    [new AuthError('Email rate limit exceeded', 429, 'over_email_send_rate_limit'), 'auth.error.tooManyCodes'],
    [new AuthError('Unable to validate email address: invalid format', 400, 'email_address_invalid'), 'auth.error.emailInvalid'],
  ] as const)('%s answers %s', async (error, expected) => {
    const updateUser = jest.fn(() => Promise.resolve({ data: { user: null }, error }));
    expect(await changeEmail('new@example.com', fakeAuth({ updateUser }))).toEqual({ ok: false, error: expected });
  });
});

describe('confirmEmailChange', () => {
  const addresses = { next: 'new@example.com', current: 'ana@example.com' };
  const wrong = new AuthError('Token has expired or is invalid', 403, 'otp_expired');

  test('tries the new address first; the account answering with the new email means the change is done', async () => {
    const verifyOtp = jest.fn(() =>
      Promise.resolve({ data: { session: { access_token: 't' }, user: user({ email: 'New@example.com' }) }, error: null }),
    );

    expect(await confirmEmailChange('123456', addresses, fakeAuth({ verifyOtp }))).toEqual({ ok: true, done: true });
    expect(verifyOtp).toHaveBeenCalledWith({ email: 'new@example.com', token: '123456', type: 'email_change' });
  });

  test('a code from the current address is tried there; it may finish the change on its own', async () => {
    const verifyOtp = jest
      .fn()
      .mockResolvedValueOnce({ data: { session: null, user: null }, error: wrong })
      .mockResolvedValueOnce({ data: { session: { access_token: 't' }, user: user({ email: 'new@example.com' }) }, error: null });

    expect(await confirmEmailChange('654321', addresses, fakeAuth({ verifyOtp }))).toEqual({ ok: true, done: true });
    expect(verifyOtp).toHaveBeenLastCalledWith({ email: 'ana@example.com', token: '654321', type: 'email_change' });
  });

  test('accepted while the email is still the old one (both addresses required): the other code is due', async () => {
    const accepted = { msg: 'Confirmation link accepted. Please proceed to confirm link sent to the other email', code: 200 };
    const verifyOtp = jest.fn(() => Promise.resolve({ data: { session: null, user: accepted }, error: null }));
    expect(await confirmEmailChange('123456', addresses, fakeAuth({ verifyOtp }))).toEqual({ ok: true, done: false });

    const stillOld = jest.fn(() => Promise.resolve({ data: { session: { access_token: 't' }, user: user() }, error: null }));
    expect(await confirmEmailChange('123456', addresses, fakeAuth({ verifyOtp: stillOld }))).toEqual({ ok: true, done: false });
  });

  test('a code neither address takes is wrong', async () => {
    const verifyOtp = jest.fn(() => Promise.resolve({ data: { session: null, user: null }, error: wrong }));
    expect(await confirmEmailChange('000000', addresses, fakeAuth({ verifyOtp }))).toEqual({ ok: false, error: 'auth.error.invalidCode' });
    expect(verifyOtp).toHaveBeenCalledTimes(2);
  });

  test('offline it stops at the first try', async () => {
    const verifyOtp = jest.fn(() => Promise.resolve({ data: { session: null, user: null }, error: new AuthRetryableFetchError('offline', 0) }));
    expect(await confirmEmailChange('123456', addresses, fakeAuth({ verifyOtp }))).toEqual({ ok: false, error: 'auth.error.network' });
    expect(verifyOtp).toHaveBeenCalledTimes(1);
  });
});

describe('fetchEmailChangeEnabled', () => {
  const rpcClient = (rpc: jest.Mock): Client => ({ rpc }) as unknown as Client;

  test('reads the server flag', async () => {
    const rpc = jest.fn(() => Promise.resolve({ data: true, error: null }));
    expect(await fetchEmailChangeEnabled(rpcClient(rpc))).toBe(true);
    expect(rpc).toHaveBeenCalledWith('email_change_enabled');
  });

  test('off, a failed read and a thrown request all count as off', async () => {
    expect(await fetchEmailChangeEnabled(rpcClient(jest.fn(() => Promise.resolve({ data: false, error: null }))))).toBe(false);
    expect(await fetchEmailChangeEnabled(rpcClient(jest.fn(() => Promise.resolve({ data: null, error: { message: 'offline' } }))))).toBe(false);
    expect(await fetchEmailChangeEnabled(rpcClient(jest.fn(() => Promise.reject(new TypeError('Network request failed')))))).toBe(false);
  });
});
