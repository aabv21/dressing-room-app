import { isValidEmail, MIN_PASSWORD_LENGTH, newPasswordProblem } from '../validation';

test('the password rule is the server\'s minimum of 8', () => {
  expect(MIN_PASSWORD_LENGTH).toBe(8);
  expect(newPasswordProblem('1234567', '1234567')).toBe('auth.error.weakPassword');
  expect(newPasswordProblem('12345678', '12345679')).toBe('auth.error.passwordMismatch');
  expect(newPasswordProblem('12345678', '12345678')).toBeNull();
});

test('a short password is reported before a mismatch', () => {
  expect(newPasswordProblem('short', 'other')).toBe('auth.error.weakPassword');
});

test('an address needs a local part, an @ and a dotted domain', () => {
  expect(isValidEmail('ana@example.com')).toBe(true);
  expect(isValidEmail('ana@example')).toBe(false);
});
