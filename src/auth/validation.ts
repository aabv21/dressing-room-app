// Deliberately permissive: it stops empty or malformed input before a request; Supabase Auth still
// decides whether an address is valid and deliverable.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_PATTERN.test(email);
}

/** `[auth] minimum_password_length` in `supabase/config.toml`; the server checks it too. */
export const MIN_PASSWORD_LENGTH = 8;

/** Why a new password typed twice can't be sent; null when it can. */
export function newPasswordProblem(password: string, confirm: string): 'auth.error.weakPassword' | 'auth.error.passwordMismatch' | null {
  if (password.length < MIN_PASSWORD_LENGTH) return 'auth.error.weakPassword';
  return password === confirm ? null : 'auth.error.passwordMismatch';
}

/** `[auth.email] otp_length` in `supabase/config.toml`: every emailed code (sign-up, reset, email change, reauthentication). */
export const CODE_LENGTH = 6;

/** Exactly `CODE_LENGTH` ASCII digits; anything else is refused before a request. */
export function isCodeFormat(code: string): boolean {
  return code.length === CODE_LENGTH && /^\d+$/.test(code);
}
