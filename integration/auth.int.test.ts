// integration/auth.int.test.ts
//
// Exercises authService against a locally running Supabase stack (see helpers.ts for the
// `.env.local` + client setup, and docs/local-stack.md for the `db:*` scripts).
// Run with `pnpm db:start && pnpm db:reset && pnpm env:local && pnpm test:int`.

import {
  confirmPasswordReset,
  requestPasswordReset,
  signInWithEmail,
  signOut,
  signUpWithEmail,
} from '../src/auth/emailAuth';
import { anonClient, createUser, deleteUser, latestEmailCode, loadIntegrationEnv, uniqueEmail } from './helpers';

loadIntegrationEnv();

const createdUserIds: string[] = [];

afterAll(async () => {
  await Promise.all(createdUserIds.map((id) => deleteUser(id)));
});

test('sign up, sign out, then sign in works', async () => {
  const email = uniqueEmail('signup-flow');
  const client = anonClient();

  const signUpResult = await signUpWithEmail(email, 'Password123!', client);
  // Local Supabase runs with confirmations off (see supabase/config.toml), so signUp returns a
  // session immediately and needsConfirmation is false.
  expect(signUpResult).toEqual({ ok: true, needsConfirmation: false });

  const { data: signedUpUser } = await client.auth.getUser();
  if (signedUpUser.user !== null) {
    createdUserIds.push(signedUpUser.user.id);
  }

  const signOutResult = await signOut(client);
  expect(signOutResult).toEqual({ ok: true });

  const signInResult = await signInWithEmail(email, 'Password123!', client);
  expect(signInResult).toEqual({ ok: true });

  const { data } = await client.auth.getUser();
  expect(data.user?.email).toBe(email);
});

// The app sends a token only while `captcha_site_key` is set; with Auth's CAPTCHA off (as here, and on the
// hosted project until the owner turns it on) GoTrue ignores it, so a key set first breaks nothing.
test('with CAPTCHA off, a token is ignored: sign-up, a password sign-in and a reset code still go through', async () => {
  const token = 'XXXX.DUMMY.TOKEN.XXXX';
  const email = uniqueEmail('captcha-token-ignored');
  const client = anonClient();

  expect(await signUpWithEmail(email, 'Password123!', client, token)).toEqual({ ok: true, needsConfirmation: false });
  const { data: signedUp } = await client.auth.getUser();
  if (signedUp.user !== null) createdUserIds.push(signedUp.user.id);

  expect(await signInWithEmail(email, 'Password123!', anonClient(), token)).toEqual({ ok: true });
  expect(await requestPasswordReset(email, anonClient(), token)).toEqual({ ok: true });
  expect(await latestEmailCode(email)).toMatch(/^\d{6}$/);
});

test('signing up an existing email gives emailInUse', async () => {
  const email = uniqueEmail('duplicate-signup');
  const userId = await createUser(email, 'Password123!');
  createdUserIds.push(userId);

  const result = await signUpWithEmail(email, 'AnotherPassword1!', anonClient());

  expect(result).toEqual({ ok: false, error: 'auth.error.emailInUse' });
});

test('the server rejects a password shorter than the app minimum of 8 as weak', async () => {
  const result = await signUpWithEmail(uniqueEmail('short-password'), 'Pass12!', anonClient());

  expect(result).toEqual({ ok: false, error: 'auth.error.weakPassword' });
});

test('a wrong password gives invalidCredentials', async () => {
  const email = uniqueEmail('wrong-password');
  const userId = await createUser(email, 'Password123!');
  createdUserIds.push(userId);

  const result = await signInWithEmail(email, 'TotallyWrongPassword!', anonClient());

  expect(result).toEqual({ ok: false, error: 'auth.error.invalidCredentials' });
});

describe('password reset', () => {
  test('request -> code -> confirm with a new password; old password stops working', async () => {
    const email = uniqueEmail('reset-flow');
    const userId = await createUser(email, 'OldPassword123!');
    createdUserIds.push(userId);

    const requestResult = await requestPasswordReset(email, anonClient());
    expect(requestResult).toEqual({ ok: true });

    const code = await latestEmailCode(email);

    const confirmResult = await confirmPasswordReset(email, code, 'NewPassword456!', anonClient());
    expect(confirmResult).toEqual({ ok: true });

    const newPasswordSignIn = await signInWithEmail(email, 'NewPassword456!', anonClient());
    expect(newPasswordSignIn).toEqual({ ok: true });

    const oldPasswordSignIn = await signInWithEmail(email, 'OldPassword123!', anonClient());
    expect(oldPasswordSignIn).toEqual({ ok: false, error: 'auth.error.invalidCredentials' });
  });

  test('a second request inside the resend window still reads as sent, so GoTrue\'s wording stays recognized', async () => {
    const email = uniqueEmail('reset-resend-window');
    const userId = await createUser(email, 'ResendWindow1!');
    createdUserIds.push(userId);
    const client = anonClient();

    expect(await requestPasswordReset(email, client)).toEqual({ ok: true });
    // Back to back, inside `[auth.email].max_frequency`: GoTrue refuses with its window wording.
    const raw = await client.auth.resetPasswordForEmail(email);
    expect(raw.error?.code).toBe('over_email_send_rate_limit');
    expect(raw.error?.message).toMatch(/only request this after/);
    expect(await requestPasswordReset(email, client)).toEqual({ ok: true });
  });

  test('a wrong code gives invalidCode and leaves the password unchanged', async () => {
    const email = uniqueEmail('reset-wrong-code');
    const userId = await createUser(email, 'OriginalPassword1!');
    createdUserIds.push(userId);

    await requestPasswordReset(email, anonClient());
    const realCode = await latestEmailCode(email);
    const wrongCode = realCode === '000000' ? '111111' : '000000';
    expect(wrongCode).not.toBe(realCode);

    const result = await confirmPasswordReset(email, wrongCode, 'ShouldNotApply1!', anonClient());

    expect(result).toEqual({ ok: false, error: 'auth.error.invalidCode' });

    const signInWithOriginal = await signInWithEmail(email, 'OriginalPassword1!', anonClient());
    expect(signInWithOriginal).toEqual({ ok: true });
  });

  test('reusing an already-used code gives invalidCode and the password stays the one set by the first use', async () => {
    const email = uniqueEmail('reset-reuse-code');
    const userId = await createUser(email, 'FirstPassword1!');
    createdUserIds.push(userId);

    await requestPasswordReset(email, anonClient());
    const code = await latestEmailCode(email);

    const firstUse = await confirmPasswordReset(email, code, 'SecondPassword2!', anonClient());
    expect(firstUse).toEqual({ ok: true });

    const secondUse = await confirmPasswordReset(email, code, 'ThirdPassword3!', anonClient());
    expect(secondUse).toEqual({ ok: false, error: 'auth.error.invalidCode' });

    const signInWithFirstUsePassword = await signInWithEmail(email, 'SecondPassword2!', anonClient());
    expect(signInWithFirstUsePassword).toEqual({ ok: true });
  });
});
