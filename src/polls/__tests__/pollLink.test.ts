// The link a poll is shared as: the GitHub Pages page, the token only in its fragment.
import { isPollToken, pollUrl } from '../pollLink';

test('the page URL with the token after #, so it never reaches a server log', () => {
  expect(pollUrl('AbCdEfGhIjKlMnOpQrStUv')).toBe('https://aabv21.github.io/dressing-room-app/poll/#AbCdEfGhIjKlMnOpQrStUv');
});

test.each([['AbCdEfGhIjKlMnOpQrStUv', true], ['short', false], ['AbCdEfGhIjKlMnOpQrSt+=', false]])('isPollToken(%p) is %p', (value, expected) => {
  expect(isPollToken(value)).toBe(expected);
});
