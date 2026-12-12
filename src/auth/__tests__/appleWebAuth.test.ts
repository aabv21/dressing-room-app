import { AuthError, AuthRetryableFetchError } from '@supabase/supabase-js';
import * as WebBrowser from 'expo-web-browser';

// Native ESM Jest mode: factories are literal objects, never outer-scope references (see authService.test.ts).
jest.mock('../../lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn(), WebBrowserResultType: { CANCEL: 'cancel' } }));

import {
  APPLE_WEB_REDIRECT,
  appleWebSignInInFlight,
  codeFromRedirect,
  type OpenAuthSession,
  resumeAppleWebSignIn,
  signInWithAppleWeb,
} from '../appleWebAuth';
import type { Client } from '../emailAuth';

const AUTHORIZE_URL = 'http://127.0.0.1:54421/auth/v1/authorize?provider=apple&code_challenge=c';

type FakeClient = {
  auth: { signInWithOAuth: jest.Mock; exchangeCodeForSession: jest.Mock };
  functions: { invoke: jest.Mock };
};

/** Auth answering the OAuth URL and a session carrying Apple's refresh token. */
function fakeClient(): FakeClient {
  return {
    auth: {
      signInWithOAuth: jest.fn(() => Promise.resolve({ data: { provider: 'apple', url: AUTHORIZE_URL, flowId: 'flow-1' }, error: null })),
      exchangeCodeForSession: jest.fn(() =>
        Promise.resolve({
          data: { session: { access_token: 'a', refresh_token: 'r', provider_refresh_token: 'apple-refresh' }, user: {} },
          error: null,
        }),
      ),
    },
    functions: { invoke: jest.fn(() => Promise.resolve({ data: { outcome: 'stored' }, error: null })) },
  };
}

const asClient = (fake: FakeClient): Client => fake as unknown as Client;
const redirect = (url: string): OpenAuthSession => jest.fn(() => Promise.resolve({ type: 'success', url }));
const flush = () => new Promise((resolve) => setImmediate(resolve));

let infoSpy: jest.SpyInstance;

beforeEach(() => {
  infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
  infoSpy.mockRestore();
});

const logged = (): string => infoSpy.mock.calls.map((args: unknown[]) => args.map(String).join(' ')).join('\n');

describe('codeFromRedirect', () => {
  test('is the code Auth put in the query', () => {
    expect(codeFromRedirect('dressingroom://auth/apple?code=abc-123')).toBe('abc-123');
  });

  test.each([
    ['an error in the query', 'dressingroom://auth/apple?error=access_denied&error_description=denied'],
    ['an error in the fragment', 'dressingroom://auth/apple?code=abc#error=server_error'],
    ['no code', 'dressingroom://auth/apple'],
    ['an empty code', 'dressingroom://auth/apple?code='],
    ['something that is not a URL', 'not a url'],
  ])('is null for %s', (_name, url) => {
    expect(codeFromRedirect(url)).toBeNull();
  });
});

describe('signInWithAppleWeb', () => {
  test("opens Auth's Apple page in an auth session that returns to dressingroom://auth/apple", async () => {
    const client = fakeClient();
    const open = redirect(`${APPLE_WEB_REDIRECT}?code=the-code`);

    await signInWithAppleWeb(asClient(client), open);

    expect(APPLE_WEB_REDIRECT).toBe('dressingroom://auth/apple');
    expect(client.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'apple',
      options: { redirectTo: 'dressingroom://auth/apple', skipBrowserRedirect: true },
    });
    expect(open).toHaveBeenCalledWith(AUTHORIZE_URL, 'dressingroom://auth/apple');
  });

  test("by default it's expo-web-browser's auth session (a Custom Tab on Android), never a WebView of the app's", async () => {
    const client = fakeClient();
    jest.mocked(WebBrowser.openAuthSessionAsync).mockResolvedValue({ type: WebBrowser.WebBrowserResultType.CANCEL });

    await signInWithAppleWeb(asClient(client));

    expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith(AUTHORIZE_URL, 'dressingroom://auth/apple');
  });

  test("exchanges the code with this flow's verifier and hands Apple's refresh token to apple-token without waiting", async () => {
    const client = fakeClient();
    client.functions.invoke.mockReturnValue(new Promise(() => undefined));

    const result = await signInWithAppleWeb(asClient(client), redirect(`${APPLE_WEB_REDIRECT}?code=the-code`));

    expect(result).toEqual({ ok: true });
    expect(client.auth.exchangeCodeForSession).toHaveBeenCalledWith('the-code', { flowId: 'flow-1' });
    expect(client.functions.invoke).toHaveBeenCalledWith('apple-token', { body: { refreshToken: 'apple-refresh' } });
  });

  test('logs only the outcome word, never the code or the token', async () => {
    const client = fakeClient();

    await signInWithAppleWeb(asClient(client), redirect(`${APPLE_WEB_REDIRECT}?code=the-code`));
    await flush();

    expect(logged()).toContain('stored');
    expect(logged()).not.toContain('the-code');
    expect(logged()).not.toContain('apple-refresh');
  });

  test.each([undefined, null, ''])('signs in without calling apple-token when the refresh token is %p', async (token) => {
    const client = fakeClient();
    client.auth.exchangeCodeForSession.mockResolvedValue({
      data: { session: { access_token: 'a', refresh_token: 'r', provider_refresh_token: token }, user: {} },
      error: null,
    });

    const result = await signInWithAppleWeb(asClient(client), redirect(`${APPLE_WEB_REDIRECT}?code=the-code`));

    expect(result).toEqual({ ok: true });
    expect(client.functions.invoke).not.toHaveBeenCalled();
  });

  test('a sign-in still succeeds when apple-token fails', async () => {
    const client = fakeClient();
    client.functions.invoke.mockRejectedValue(new Error('network down apple-refresh'));

    await expect(signInWithAppleWeb(asClient(client), redirect(`${APPLE_WEB_REDIRECT}?code=the-code`))).resolves.toEqual({ ok: true });
    await flush();

    expect(logged()).toContain('failed');
    expect(logged()).not.toContain('apple-refresh');
  });

  test.each(['cancel', 'dismiss'])('a %s from the tab is a cancel, with nothing exchanged', async (type) => {
    const client = fakeClient();

    const result = await signInWithAppleWeb(asClient(client), jest.fn(() => Promise.resolve({ type })));

    expect(result).toEqual({ ok: false, error: 'auth.error.cancelled' });
    expect(client.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  test.each(['locked', 'opened'])("the tab's %s result is appleIncomplete", async (type) => {
    const client = fakeClient();

    const result = await signInWithAppleWeb(asClient(client), jest.fn(() => Promise.resolve({ type })));

    expect(result).toEqual({ ok: false, error: 'auth.error.appleIncomplete' });
    expect(client.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  test.each([
    ['an error', `${APPLE_WEB_REDIRECT}?error=access_denied&error_description=user_cancelled_authorize`],
    ['no code', APPLE_WEB_REDIRECT],
  ])('a redirect with %s is appleIncomplete, with nothing exchanged', async (_name, url) => {
    const client = fakeClient();

    const result = await signInWithAppleWeb(asClient(client), redirect(url));

    expect(result).toEqual({ ok: false, error: 'auth.error.appleIncomplete' });
    expect(client.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  test.each([
    ['offline', new AuthRetryableFetchError('Failed to fetch', 0), 'auth.error.network'],
    ['too many attempts', new AuthError('Too many requests', 429, 'over_request_rate_limit'), 'auth.error.rateLimited'],
    ['an expired or unknown flow', new AuthError('invalid flow state, no valid flow state found', 404, 'flow_state_not_found'), 'auth.error.appleIncomplete'],
  ])('an exchange that fails %s is %s', async (_name, error, key) => {
    const client = fakeClient();
    client.auth.exchangeCodeForSession.mockResolvedValue({ data: { session: null, user: null }, error });

    const result = await signInWithAppleWeb(asClient(client), redirect(`${APPLE_WEB_REDIRECT}?code=the-code`));

    expect(result).toEqual({ ok: false, error: key });
    expect(client.functions.invoke).not.toHaveBeenCalled();
  });

  test('an OAuth URL that cannot be built opens no tab', async () => {
    const client = fakeClient();
    client.auth.signInWithOAuth.mockResolvedValue({ data: { provider: 'apple', url: null }, error: new AuthError('boom', 500) });
    const open = redirect(`${APPLE_WEB_REDIRECT}?code=the-code`);

    const result = await signInWithAppleWeb(asClient(client), open);

    expect(result).toEqual({ ok: false, error: 'auth.error.unknown' });
    expect(open).not.toHaveBeenCalled();
  });

  test('a tab that throws maps through the usual error keys', async () => {
    const client = fakeClient();

    const result = await signInWithAppleWeb(asClient(client), jest.fn(() => Promise.reject(new TypeError('Network request failed'))));

    expect(result).toEqual({ ok: false, error: 'auth.error.network' });
  });

  test('is in flight from the start until it settles, a throw included', async () => {
    const client = fakeClient();
    let finish: (value: { type: string; url?: string }) => void = () => undefined;
    const open = jest.fn(
      () =>
        new Promise<{ type: string; url?: string }>((resolve) => {
          finish = resolve;
        }),
    );

    expect(appleWebSignInInFlight()).toBe(false);
    const pending = signInWithAppleWeb(asClient(client), open);
    expect(appleWebSignInInFlight()).toBe(true);
    await flush();
    finish({ type: 'success', url: `${APPLE_WEB_REDIRECT}?code=the-code` });
    await pending;
    expect(appleWebSignInInFlight()).toBe(false);

    await signInWithAppleWeb(asClient(client), jest.fn(() => Promise.reject(new Error('boom'))));
    expect(appleWebSignInInFlight()).toBe(false);
  });
});

describe('resumeAppleWebSignIn', () => {
  test("exchanges a code Android handed the router (no flow id survives a restart) and hands over Apple's token", async () => {
    const client = fakeClient();

    const result = await resumeAppleWebSignIn('the-code', asClient(client));

    expect(result).toEqual({ ok: true });
    expect(client.auth.exchangeCodeForSession).toHaveBeenCalledWith('the-code', undefined);
    expect(client.functions.invoke).toHaveBeenCalledWith('apple-token', { body: { refreshToken: 'apple-refresh' } });
  });

  test("a code this phone holds no verifier for is appleIncomplete and changes nothing", async () => {
    const client = fakeClient();
    client.auth.exchangeCodeForSession.mockResolvedValue({ data: { session: null, user: null }, error: new AuthError('PKCE code verifier not found in storage.', 400, 'pkce_code_verifier_not_found') });

    await expect(resumeAppleWebSignIn('the-code', asClient(client))).resolves.toEqual({ ok: false, error: 'auth.error.appleIncomplete' });
    expect(client.functions.invoke).not.toHaveBeenCalled();
  });
});
