import { isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';

export type AuthErrorKey =
  | 'auth.error.invalidCredentials'
  | 'auth.error.emailInUse'
  | 'auth.error.weakPassword'
  | 'auth.error.samePassword'
  | 'auth.error.sameEmail'
  | 'auth.error.emailInvalid'
  | 'auth.error.invalidCode'
  | 'auth.error.rateLimited'
  | 'auth.error.tooManyCodes'
  | 'auth.error.tooManyEmails'
  | 'auth.error.network'
  | 'auth.error.cancelled'
  | 'auth.error.captcha'
  | 'auth.error.emailNotConfirmed'
  | 'auth.error.appleIncomplete'
  | 'auth.error.unknown';

const CODE_TO_KEY: Readonly<Record<string, AuthErrorKey>> = {
  invalid_credentials: 'auth.error.invalidCredentials',
  user_already_exists: 'auth.error.emailInUse',
  email_exists: 'auth.error.emailInUse',
  weak_password: 'auth.error.weakPassword',
  same_password: 'auth.error.samePassword',
  reauthentication_not_valid: 'auth.error.invalidCode',
  email_address_invalid: 'auth.error.emailInvalid',
  otp_expired: 'auth.error.invalidCode',
  invalid_otp: 'auth.error.invalidCode',
  over_email_send_rate_limit: 'auth.error.rateLimited',
  over_request_rate_limit: 'auth.error.rateLimited',
  captcha_failed: 'auth.error.captcha',
  email_not_confirmed: 'auth.error.emailNotConfirmed',
};

/** Auth releases before `captcha_failed` covered a missing token answered a 500 naming the captcha. */
const CAPTCHA_MESSAGE = /captcha/i;

/** The native-module codes surfaced when a user cancels an Apple or Google sign-in sheet. */
const CANCEL_CODES: ReadonlySet<string> = new Set(['ERR_REQUEST_CANCELED', 'SIGN_IN_CANCELLED']);

function hasStringCode(error: unknown): error is { code: string } {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string';
}

/**
 * Maps any error `authService` might throw or receive from supabase-js, Apple or Google sign-in
 * to a translated-message key, so screens never show a raw provider error to the user.
 */
export function toAuthErrorKey(error: unknown): AuthErrorKey {
  if (isAuthRetryableFetchError(error) || error instanceof TypeError) {
    return 'auth.error.network';
  }
  if (hasStringCode(error) && CANCEL_CODES.has(error.code)) {
    return 'auth.error.cancelled';
  }
  if (isAuthError(error) && CAPTCHA_MESSAGE.test(error.message)) {
    return 'auth.error.captcha';
  }
  if (isAuthError(error) && error.code !== undefined) {
    return CODE_TO_KEY[error.code] ?? 'auth.error.unknown';
  }
  return 'auth.error.unknown';
}
