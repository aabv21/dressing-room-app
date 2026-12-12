// integration/appleWeb.int.test.ts
//
// Android's web sign-in hands `apple-token` the provider refresh token Auth returned. Through the real
// gateway, the function checks it with the Apple mock's `refresh_token` grant under the local Services ID
// (`APPLE_SERVICES_ID` in config.toml), stores it as `web` only for the caller's own Apple user, and
// `delete-account` revokes it with that same Services ID; an iPhone's token keeps its own row beside it.
// Also: a PKCE code works only with the verifier of the flow that started it. Needs the Edge Runtime.

import { createHash, randomUUID } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import { requestPasswordReset, signInWithEmail } from '../src/auth/emailAuth';
import type { Database } from '../src/lib/database.types';
import {
  anonClient,
  createUser,
  deleteUser,
  invokeFunction,
  latestEmailCode,
  linkAppleIdentity,
  loadIntegrationEnv,
  localSecret,
  serviceClient,
  uniqueEmail,
} from './helpers';
import { mockAppleRefreshToken, mockAppleSubject, type MockServices, startMockServices } from './mockServices';

loadIntegrationEnv();

type SignedIn = { id: string; client: SupabaseClient<Database> };

const PASSWORD = 'Password123!';
const FUNCTION_TIMEOUT_MS = 60_000;
const SERVICES_ID = localSecret('APPLE_SERVICES_ID');
const BUNDLE_ID = localSecret('APPLE_CLIENT_ID');

let mock: MockServices;
let owner: SignedIn;
let stranger: SignedIn;
// The token the owner's Apple user signed in with on Android.
const code = `web-${randomUUID()}`;
const ownersToken = mockAppleRefreshToken(code);

async function signedIn(label: string): Promise<SignedIn> {
  const email = uniqueEmail(label);
  const id = await createUser(email, PASSWORD);
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  return { id, client };
}

async function storedTokens(userId: string): Promise<unknown> {
  const { data, error } = await serviceClient()
    .from('apple_tokens')
    .select('refresh_token, client_kind')
    .eq('user_id', userId)
    .order('client_kind');
  expect(error).toBeNull();
  return data;
}

beforeAll(async () => {
  mock = await startMockServices();
  owner = await signedIn('apple-web-owner');
  stranger = await signedIn('apple-web-stranger');
  await linkAppleIdentity(owner.id, mockAppleSubject(code));
}, FUNCTION_TIMEOUT_MS);

afterAll(async () => {
  try {
    await mock.close();
  } finally {
    await Promise.all([deleteUser(owner.id), deleteUser(stranger.id)]);
  }
});

test('the Services ID and the bundle id differ locally, so every client_id below proves which one was used', () => {
  expect(SERVICES_ID).not.toBe(BUNDLE_ID);
});

test('apple-token checks a web refresh token with Apple under the Services ID and stores it as web', async () => {
  const { status, body } = await invokeFunction(owner.client, 'apple-token', { refreshToken: ownersToken });

  expect(status).toBe(200);
  expect(body).toEqual({ outcome: 'stored' });
  const [check] = mock.appleForms('/auth/token');
  expect(mock.appleForms('/auth/token')).toHaveLength(1);
  expect(check?.get('grant_type')).toBe('refresh_token');
  expect(check?.get('refresh_token')).toBe(ownersToken);
  expect(check?.get('client_id')).toBe(SERVICES_ID);
  expect(await storedTokens(owner.id)).toEqual([{ refresh_token: ownersToken, client_kind: 'web' }]);
  expect(mock.appleForms('/auth/revoke')).toHaveLength(0);
}, FUNCTION_TIMEOUT_MS);

test('a web token for an Apple user who isn’t the caller’s is not stored, and is revoked with the Services ID', async () => {
  const foreign = mockAppleRefreshToken(`web-${randomUUID()}`);

  const { status, body } = await invokeFunction(stranger.client, 'apple-token', { refreshToken: foreign });

  expect(status).toBe(200);
  expect(body).toEqual({ outcome: 'identity_mismatch' });
  expect(await storedTokens(stranger.id)).toEqual([]);
  const revokes = mock.appleForms('/auth/revoke').filter((form) => form.get('token') === foreign);
  expect(revokes.map((form) => form.get('client_id'))).toEqual([SERVICES_ID]);
}, FUNCTION_TIMEOUT_MS);

test('a token Apple doesn’t accept stores nothing and revokes nothing', async () => {
  const { status, body } = await invokeFunction(stranger.client, 'apple-token', { refreshToken: 'not-from-apple' });

  expect(status).toBe(200);
  expect(body).toEqual({ outcome: 'exchange_failed' });
  expect(await storedTokens(stranger.id)).toEqual([]);
  expect(mock.appleForms('/auth/revoke').filter((form) => form.get('token') === 'not-from-apple')).toHaveLength(0);
}, FUNCTION_TIMEOUT_MS);

// Uses the owner's web row from the first test.
test('delete-account revokes the web token with the Services ID, not the bundle id', async () => {
  const { status, body } = await invokeFunction(owner.client, 'delete-account', {});

  expect(status).toBe(200);
  expect(body).toEqual({ outcome: 'deleted' });
  const revokes = mock.appleForms('/auth/revoke').filter((form) => form.get('token') === ownersToken);
  expect(revokes.map((form) => form.get('client_id'))).toEqual([SERVICES_ID]);
  expect(await storedTokens(owner.id)).toEqual([]);
}, FUNCTION_TIMEOUT_MS);

describe('an iPhone and an Android sign-in for one account', () => {
  /** Signs `user` in with Apple both ways, in `order`; each Apple user is linked first, as Auth would. */
  async function signInBothWays(user: SignedIn, order: readonly ('native' | 'web')[]): Promise<{ native: string; web: string }> {
    const nativeCode = `ios-${randomUUID()}`;
    const webCode = `android-${randomUUID()}`;
    await linkAppleIdentity(user.id, mockAppleSubject(nativeCode));
    await linkAppleIdentity(user.id, mockAppleSubject(webCode));
    const tokens = { native: mockAppleRefreshToken(nativeCode), web: mockAppleRefreshToken(webCode) };
    for (const kind of order) {
      const body = kind === 'native' ? { code: nativeCode } : { refreshToken: tokens.web };
      expect((await invokeFunction(user.client, 'apple-token', body)).body).toEqual({ outcome: 'stored' });
    }
    return tokens;
  }

  test.each([
    ['iPhone first, then Android', ['native', 'web'] as const],
    ['Android first, then iPhone', ['web', 'native'] as const],
  ])('%s: both tokens kept, and deleting the account revokes each with its own client id', async (_name, order) => {
    const user = await signedIn('apple-both');
    const tokens = await signInBothWays(user, order);

    expect(await storedTokens(user.id)).toEqual([
      { refresh_token: tokens.native, client_kind: 'native' },
      { refresh_token: tokens.web, client_kind: 'web' },
    ]);

    const { status, body } = await invokeFunction(user.client, 'delete-account', {});

    expect(status).toBe(200);
    expect(body).toEqual({ outcome: 'deleted' });
    const revokedWith = (token: string): (string | null)[] =>
      mock.appleForms('/auth/revoke').flatMap((form) => (form.get('token') === token ? [form.get('client_id')] : []));
    expect(revokedWith(tokens.native)).toEqual([BUNDLE_ID]);
    expect(revokedWith(tokens.web)).toEqual([SERVICES_ID]);
    expect(await storedTokens(user.id)).toEqual([]);
  }, FUNCTION_TIMEOUT_MS);
});

// The redirect's code is only half of a sign-in: Auth exchanges it only with the verifier of the flow that
// started it, so a code from someone else's flow (a crafted `dressingroom://auth/apple?code=…`) is useless here.
// No Apple provider runs locally, so the code comes from a PKCE password reset's emailed link, minted the same way.
test('a PKCE code works only with the verifier of the flow that started it', async () => {
  const email = uniqueEmail('pkce-csrf');
  const attackerId = await createUser(email, 'Password123!');
  try {
    const attacker = anonClient();
    expect(await requestPasswordReset(email, attacker)).toEqual({ ok: true });
    const otp = await latestEmailCode(email);
    // What the email's link would carry: GoTrue's token hash, `pkce_` for a PKCE flow.
    const tokenHash = `pkce_${createHash('sha224').update(email + otp).digest('hex')}`;
    const verify = new URL('/auth/v1/verify', process.env.EXPO_PUBLIC_SUPABASE_URL);
    verify.search = new URLSearchParams({ token: tokenHash, type: 'recovery', redirect_to: 'dressingroom://auth/apple' }).toString();
    const redirect = await fetch(verify, { redirect: 'manual' });
    const code = new URL(redirect.headers.get('location') ?? 'dressingroom://none').searchParams.get('code');
    expect(code).toMatch(/\S/);

    // The victim's phone holds a verifier of its own (any started flow); the attacker's code fails with it.
    const victim = anonClient();
    await victim.auth.signInWithOAuth({ provider: 'apple', options: { redirectTo: 'dressingroom://auth/apple', skipBrowserRedirect: true } });
    const foreign = await victim.auth.exchangeCodeForSession(code ?? '');
    expect(foreign.error).not.toBeNull();
    expect(foreign.data.session).toBeNull();
    expect((await victim.auth.getSession()).data.session).toBeNull();

    // A phone with no verifier at all never even asks Auth.
    const fresh = await anonClient().auth.exchangeCodeForSession(code ?? '');
    expect(fresh.error?.name).toBe('AuthPKCECodeVerifierMissingError');

    // The code itself was good: the flow's own verifier turns it into the attacker's session.
    const own = await attacker.auth.exchangeCodeForSession(code ?? '');
    expect(own.error).toBeNull();
    expect(own.data.session?.user.id).toBe(attackerId);
  } finally {
    await deleteUser(attackerId);
  }
}, FUNCTION_TIMEOUT_MS);
