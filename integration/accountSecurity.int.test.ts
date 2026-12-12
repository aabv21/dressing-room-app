// integration/accountSecurity.int.test.ts
//
// Changing the password and the email while signed in, against the local stack's Auth. Locally
// `secure_password_change = false` (no reauthentication asked, though its code still works) and
// `double_confirm_changes = true` with confirmations on, as the hosted project's gate wants: an email change
// needs a code from each address. Codes come from Mailpit.

import { changeEmail, changePassword, confirmEmailChange, loadSecurityState, sendReauthCode } from '../src/auth/accountSecurity';
import { signInWithEmail, signOut } from '../src/auth/emailAuth';
import { anonClient, createUser, deleteUser, latestEmailCode, loadIntegrationEnv, uniqueEmail } from './helpers';

loadIntegrationEnv();

const PASSWORD = 'Password123!';
const createdUserIds: string[] = [];

async function signedIn(label: string) {
  const email = uniqueEmail(label);
  createdUserIds.push(await createUser(email, PASSWORD));
  const client = anonClient();
  expect(await signInWithEmail(email, PASSWORD, client)).toEqual({ ok: true });
  return { email, client };
}

afterAll(async () => {
  await Promise.all(createdUserIds.map((id) => deleteUser(id)));
});

test('an email account can change its password; the old one stops working', async () => {
  const { email, client } = await signedIn('security-password');
  expect(await loadSecurityState(client)).toEqual({ email, pendingEmail: null, hasPassword: true, providers: [] });

  expect(await changePassword('NewPassword456!', null, client)).toEqual({ ok: true });
  expect(await signOut(client)).toEqual({ ok: true });

  expect(await signInWithEmail(email, PASSWORD, anonClient())).toEqual({ ok: false, error: 'auth.error.invalidCredentials' });
  expect(await signInWithEmail(email, 'NewPassword456!', anonClient())).toEqual({ ok: true });
});

test("a password change signs the account's other phones out at their next refresh", async () => {
  const { email, client } = await signedIn('security-other-phone');
  const otherPhone = anonClient();
  expect(await signInWithEmail(email, PASSWORD, otherPhone)).toEqual({ ok: true });

  expect(await changePassword('NewPassword456!', null, client)).toEqual({ ok: true });

  const refreshed = await otherPhone.auth.refreshSession();
  expect(refreshed.error).not.toBeNull();
  expect(refreshed.data.session).toBeNull();
  expect((await client.auth.refreshSession()).error).toBeNull();
});

test('the same password again is refused, and a short one is weak', async () => {
  const { client } = await signedIn('security-same');
  expect(await changePassword(PASSWORD, null, client)).toEqual({ ok: false, error: 'auth.error.samePassword' });
  expect(await changePassword('short', null, client)).toEqual({ ok: false, error: 'auth.error.weakPassword' });
});

test('the reauthentication code from the email is accepted as the nonce', async () => {
  const { email, client } = await signedIn('security-reauth');
  expect(await sendReauthCode(client)).toEqual({ ok: true });
  const code = await latestEmailCode(email);

  expect(await changePassword('Reauthed789!', code, client)).toEqual({ ok: true });
  expect(await signInWithEmail(email, 'Reauthed789!', anonClient())).toEqual({ ok: true });
});

test("an email change needs both addresses' codes: one alone leaves the other due, then the new address signs in", async () => {
  const { email, client } = await signedIn('security-email');
  const next = uniqueEmail('security-email-new');

  expect(await changeEmail(next, client)).toEqual({ ok: true, pending: true });
  expect(await loadSecurityState(client)).toEqual(expect.objectContaining({ email, pendingEmail: next }));
  const fromCurrent = await latestEmailCode(email);
  const fromNext = await latestEmailCode(next);
  expect(fromCurrent).not.toBe(fromNext);

  expect(await confirmEmailChange('000000', { next, current: email }, client)).toEqual({ ok: false, error: 'auth.error.invalidCode' });
  // Auth doesn't auto-confirm, so the current address's code alone doesn't move the account.
  expect(await confirmEmailChange(fromCurrent, { next, current: email }, client)).toEqual({ ok: true, done: false });
  expect(await loadSecurityState(client)).toEqual(expect.objectContaining({ email, pendingEmail: next }));
  expect(await confirmEmailChange(fromNext, { next, current: email }, client)).toEqual({ ok: true, done: true });

  expect(await loadSecurityState(client)).toEqual(expect.objectContaining({ email: next, pendingEmail: null }));
  expect(await signInWithEmail(next, PASSWORD, anonClient())).toEqual({ ok: true });
  expect(await signInWithEmail(email, PASSWORD, anonClient())).toEqual({ ok: false, error: 'auth.error.invalidCredentials' });
});

test("another account's address is in use", async () => {
  const other = await signedIn('security-taken');
  const { client } = await signedIn('security-taker');
  expect(await changeEmail(other.email, client)).toEqual({ ok: false, error: 'auth.error.emailInUse' });
});
