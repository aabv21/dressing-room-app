import { clearCodeScreenHandoff, handOffToCodeScreen, readCodeScreenHandoff } from '../signUpHandoff';

afterEach(() => {
  clearCodeScreenHandoff();
});

test('nothing is handed over until a sign-up or sign-in on this phone does it', () => {
  expect(readCodeScreenHandoff()).toBeNull();
});

test("the code screen reads what Welcome handed it, password included, until it's cleared", () => {
  handOffToCodeScreen({ email: 'new@example.com', from: 'signup', password: 'Password123!' });

  expect(readCodeScreenHandoff()).toEqual({ email: 'new@example.com', from: 'signup', password: 'Password123!' });
  clearCodeScreenHandoff();
  expect(readCodeScreenHandoff()).toBeNull();
});

test('a new hand-off replaces the last one', () => {
  handOffToCodeScreen({ email: 'first@example.com', from: 'signup', password: 'Password123!' });
  handOffToCodeScreen({ email: 'second@example.com', from: 'signin' });

  expect(readCodeScreenHandoff()).toEqual({ email: 'second@example.com', from: 'signin' });
});
