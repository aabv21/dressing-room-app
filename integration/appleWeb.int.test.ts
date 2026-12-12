// integration/appleWeb.int.test.ts
//
// Android's web sign-in hands `apple-token` the provider refresh token Auth returned. Through the real
// gateway, the function checks it with the Apple mock's `refresh_token` grant under the local Services ID
// (`APPLE_SERVICES_ID` in config.toml), stores it as `web` only for the caller's own Apple user, and
// `delete-account` revokes it with that same Services ID. Needs the Edge Runtime (`pnpm db:start`).

import { randomUUID } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import { signInWithEmail } from '../src/auth/emailAuth';
import type { Database } from '../src/lib/database.types';
import {
  anonClient,
  createUser,
  deleteUser,
  invokeFunction,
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
  const { data, error } = await serviceClient().from('apple_tokens').select('refresh_token, client_kind').eq('user_id', userId);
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
  const revokes = mock.appleForms('/auth/revoke');
  expect(revokes.map((form) => [form.get('token'), form.get('client_id')])).toEqual([[foreign, SERVICES_ID]]);
}, FUNCTION_TIMEOUT_MS);

test('a token Apple doesn’t accept stores nothing and revokes nothing', async () => {
  const { status, body } = await invokeFunction(stranger.client, 'apple-token', { refreshToken: 'not-from-apple' });

  expect(status).toBe(200);
  expect(body).toEqual({ outcome: 'exchange_failed' });
  expect(await storedTokens(stranger.id)).toEqual([]);
  expect(mock.appleForms('/auth/revoke')).toHaveLength(1);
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
