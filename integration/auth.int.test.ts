// integration/auth.int.test.ts
//
// Exercises authService against a locally running Supabase stack (see helpers.ts for the
// `.env.local` + client setup, and docs/local-stack.md for the `db:*` scripts).
// Run with `pnpm db:start && pnpm db:reset && pnpm env:local && pnpm test:int`.

import {
  claimSignUpPassword,
  confirmPasswordReset,
  requestPasswordReset,
  resendSignUpCode,
  signInWithEmail,
  signOut,
  signUpWithEmail,
  startSession,
  verifySignUpCode,
} from '../src/auth/emailAuth';
import {
  anonClient,
  createUser,
  deleteUser,
  latestEmail,
  latestEmailCode,
  loadIntegrationEnv,
  messageCount,
  pkceFlowsOf,
  serviceClient,
  uniqueEmail,
} from './helpers';

loadIntegrationEnv();

const createdUserIds: string[] = [];

afterAll(async () => {
  await Promise.all(createdUserIds.map((id) => deleteUser(id)));
});

/** The id of an account made by sign-up (whose answer carries no session), for cleanup. */
async function userIdOf(email: string): Promise<string> {
  const { data, error } = await serviceClient().auth.admin.listUsers({ perPage: 1000 });
  if (error !== null) throw error;
  const user = data.users.find((candidate) => candidate.email === email);
  if (user === undefined) throw new Error(`No account for ${email}`);
  return user.id;
}

/**
 * What the code screen does with a code: check it on a verifier of its own, make the password typed at
 * sign-up the account's (none after a sign-in), then hand the session to `app`.
 */
async function confirmAsTheApp(email: string, code: string, typedAtSignUp: string | null, app = anonClient()) {
  const verifier = anonClient();
  const verified = await verifySignUpCode(email, code, verifier);
  if (!verified.ok) return verified;
  if (typedAtSignUp !== null) {
    const claimed = await claimSignUpPassword(typedAtSignUp, verifier);
    if (!claimed.ok) return claimed;
  }
  return startSession(verified.session, app);
}

/** A wrong code, sure to differ from the real one. */
function otherThan(code: string): string {
  return code === '000000' ? '111111' : '000000';
}

// Local Auth runs with confirmations on (supabase/config.toml), as the hosted project will.
test('sign up, a sign-in before confirming, a wrong code, then the emailed code signs in', async () => {
  const email = uniqueEmail('signup-flow');
  const client = anonClient();

  expect(await signUpWithEmail(email, 'Password123!', client)).toEqual({ ok: true, needsConfirmation: true });
  const userId = await userIdOf(email);
  createdUserIds.push(userId);
  expect((await client.auth.getSession()).data.session).toBeNull();
  // The app's PKCE flow type reached Auth; the 6-digit code below works all the same.
  expect(await pkceFlowsOf(userId)).toEqual(['email/signup']);

  const message = await latestEmail(email);
  expect(message.Subject).toBe('Your Dressing Room sign-up code');
  // Code only: the app has no link handling, so the email must not offer one.
  expect(message.HTML).not.toMatch(/href|https?:\/\//);
  const code = await latestEmailCode(email);

  expect(await signInWithEmail(email, 'Password123!', anonClient())).toEqual({ ok: false, error: 'auth.error.emailNotConfirmed' });
  // The right password comes first: a wrong one says nothing about the address.
  expect(await signInWithEmail(email, 'WrongPassword1!', anonClient())).toEqual({ ok: false, error: 'auth.error.invalidCredentials' });
  expect(await confirmAsTheApp(email, otherThan(code), 'Password123!', client)).toEqual({ ok: false, error: 'auth.error.invalidCode' });

  expect(await confirmAsTheApp(email, code, 'Password123!', client)).toEqual({ ok: true });
  const { data } = await client.auth.getUser();
  expect(data.user?.email).toBe(email);

  expect(await signOut(client)).toEqual({ ok: true });
  expect(await signInWithEmail(email, 'Password123!', client)).toEqual({ ok: true });
});

// The app sends a token only while `captcha_site_key` is set; with Auth's CAPTCHA off (as here, and on the
// hosted project until the owner turns it on) GoTrue ignores it, so a key set first breaks nothing.
test('with CAPTCHA off, a token is ignored: sign-up, a new code, a password sign-in and a reset code still go through', async () => {
  const token = 'XXXX.DUMMY.TOKEN.XXXX';
  const email = uniqueEmail('captcha-token-ignored');
  const client = anonClient();

  expect(await signUpWithEmail(email, 'Password123!', client, token)).toEqual({ ok: true, needsConfirmation: true });
  createdUserIds.push(await userIdOf(email));
  // The sign-up's own email first: Mailpit can record it a beat after Auth answers.
  await latestEmail(email);
  const sent = await messageCount(email);
  // Past local `max_frequency` (1 s), so the resend sends rather than reading the window as sent.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  expect(await resendSignUpCode(email, client, token)).toEqual({ ok: true });
  expect(await confirmAsTheApp(email, await latestEmailCode(email, sent), 'Password123!', client)).toEqual({ ok: true });

  expect(await signInWithEmail(email, 'Password123!', anonClient(), token)).toEqual({ ok: true });
  expect(await requestPasswordReset(email, anonClient(), token)).toEqual({ ok: true });
  expect(await latestEmailCode(email)).toMatch(/^\d{6}$/);
});

// GoTrue answers a confirmed address like a new one (200, an obfuscated user, no session) and sends
// nothing, so the code screen's copy can't promise a code.
test('a confirmed address signing up again gets the answer a new one gets, no email, and keeps its password', async () => {
  const email = uniqueEmail('duplicate-signup');
  const userId = await createUser(email, 'Password123!');
  createdUserIds.push(userId);

  expect(await signUpWithEmail(email, 'AnotherPassword1!', anonClient())).toEqual({ ok: true, needsConfirmation: true });
  expect(await resendSignUpCode(email, anonClient())).toEqual({ ok: true });

  // Give a stray email time to land before checking there is none.
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(await messageCount(email)).toBe(0);
  expect(await signInWithEmail(email, 'Password123!', anonClient())).toEqual({ ok: true });
  expect(await signInWithEmail(email, 'AnotherPassword1!', anonClient())).toEqual({ ok: false, error: 'auth.error.invalidCredentials' });
});

test('a new code on request: inside the window it reads as sent; the newest code confirms and replaces the first', async () => {
  const email = uniqueEmail('signup-resend');
  const client = anonClient();
  expect(await signUpWithEmail(email, 'Password123!', client)).toEqual({ ok: true, needsConfirmation: true });
  createdUserIds.push(await userIdOf(email));
  const first = await latestEmailCode(email);

  // Back to back, inside `[auth.email].max_frequency`: GoTrue refuses with its window wording.
  const raw = await client.auth.resend({ type: 'signup', email });
  expect(raw.error?.code).toBe('over_email_send_rate_limit');
  expect(raw.error?.message).toMatch(/only request this after/);
  expect(await resendSignUpCode(email, client)).toEqual({ ok: true });

  await new Promise((resolve) => setTimeout(resolve, 1100));
  const sent = await messageCount(email);
  expect(await resendSignUpCode(email, client)).toEqual({ ok: true });
  const newest = await latestEmailCode(email, sent);
  // One chance in a million the two codes match; then there's no earlier code to refuse.
  if (newest !== first) expect(await confirmAsTheApp(email, first, null, client)).toEqual({ ok: false, error: 'auth.error.invalidCode' });
  expect(await confirmAsTheApp(email, newest, null, client)).toEqual({ ok: true });
  expect((await client.auth.getUser()).data.user?.email).toBe(email);
});

// GoTrue doesn't trust a second sign-up's password for an address it can't yet tie to anyone: it keeps
// the first, which is why the app makes the confirmer's password the account's.
test("Auth alone keeps a waiting address's first password when it's signed up again", async () => {
  const email = uniqueEmail('signup-twice');
  expect(await signUpWithEmail(email, 'FirstPassword1!', anonClient())).toEqual({ ok: true, needsConfirmation: true });
  createdUserIds.push(await userIdOf(email));
  await latestEmail(email);
  const sent = await messageCount(email);

  await new Promise((resolve) => setTimeout(resolve, 1100));
  expect(await signUpWithEmail(email, 'SecondPassword2!', anonClient())).toEqual({ ok: true, needsConfirmation: true });
  // The code alone, without the app's password step.
  expect(await confirmAsTheApp(email, await latestEmailCode(email, sent), null)).toEqual({ ok: true });

  expect(await signInWithEmail(email, 'FirstPassword1!', anonClient())).toEqual({ ok: true });
  expect(await signInWithEmail(email, 'SecondPassword2!', anonClient())).toEqual({ ok: false, error: 'auth.error.invalidCredentials' });
});

test("an attacker signs up a victim's address first; the victim signs up and confirms in the app: only the victim's password works", async () => {
  const email = uniqueEmail('pre-account-takeover');
  expect(await signUpWithEmail(email, 'AttackerPassword1!', anonClient())).toEqual({ ok: true, needsConfirmation: true });
  createdUserIds.push(await userIdOf(email));
  await latestEmail(email);
  const sent = await messageCount(email);

  await new Promise((resolve) => setTimeout(resolve, 1100));
  const victim = anonClient();
  expect(await signUpWithEmail(email, 'VictimPassword1!', victim)).toEqual({ ok: true, needsConfirmation: true });
  expect(await confirmAsTheApp(email, await latestEmailCode(email, sent), 'VictimPassword1!', victim)).toEqual({ ok: true });
  expect((await victim.auth.getUser()).data.user?.email).toBe(email);

  expect(await signInWithEmail(email, 'AttackerPassword1!', anonClient())).toEqual({ ok: false, error: 'auth.error.invalidCredentials' });
  expect(await signInWithEmail(email, 'VictimPassword1!', anonClient())).toEqual({ ok: true });
  // The victim's session survives its own password change.
  expect((await victim.auth.refreshSession()).error).toBeNull();
});

test("the code's session reaches the app's client only when it's handed over", async () => {
  const email = uniqueEmail('signup-detached');
  expect(await signUpWithEmail(email, 'Password123!', anonClient())).toEqual({ ok: true, needsConfirmation: true });
  createdUserIds.push(await userIdOf(email));
  const verifier = anonClient();
  const app = anonClient();

  const verified = await verifySignUpCode(email, await latestEmailCode(email), verifier);
  expect(verified.ok).toBe(true);
  expect((await app.auth.getSession()).data.session).toBeNull();
  if (!verified.ok) return;
  expect(await claimSignUpPassword('Password123!', verifier)).toEqual({ ok: true });
  expect(await startSession(verified.session, app)).toEqual({ ok: true });
  expect((await app.auth.getUser()).data.user?.email).toBe(email);
});

test('a new code for an address with no account reads as sent and sends nothing', async () => {
  const email = uniqueEmail('resend-unknown');

  expect(await resendSignUpCode(email, anonClient())).toEqual({ ok: true });
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(await messageCount(email)).toBe(0);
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
    // The app's PKCE flow type reached Auth; the 6-digit code below works all the same.
    expect(await pkceFlowsOf(userId)).toEqual(['recovery']);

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
