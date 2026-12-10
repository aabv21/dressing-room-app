// A stand-in for `src/auth/accountSecurity.ts` in suites that render Profile, so they never load the
// Supabase client. Use with:
//
//   jest.mock('../auth/accountSecurity', () => require('../test/accountSecurityMock'));
//
// The sign-in methods are read as an email account's, and "Change email" as off (the server's default),
// unless a test sets `jest.mocked(…)`.
export const loadSecurityState = jest.fn(() =>
  Promise.resolve({ email: 'ana@example.com', pendingEmail: null, hasPassword: true, providers: [] }),
);
export const fetchEmailChangeEnabled = jest.fn(() => Promise.resolve(false));
export const changePassword = jest.fn(() => Promise.resolve({ ok: true as const }));
export const sendReauthCode = jest.fn(() => Promise.resolve({ ok: true as const }));
export const changeEmail = jest.fn(() => Promise.resolve({ ok: true as const, pending: true }));
export const confirmEmailChange = jest.fn(() => Promise.resolve({ ok: true as const, done: true }));
