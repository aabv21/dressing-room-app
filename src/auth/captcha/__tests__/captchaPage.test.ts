import { CAPTCHA_PAGE_URL, captchaPageUrl, isAllowedNavigation, parseCaptchaMessage } from '../captchaPage';

const PAGE = 'https://aabv21.github.io/dressing-room-app/captcha.html';
const TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

describe('captchaPageUrl', () => {
  test('the hosted page with the site key and the theme', () => {
    expect(CAPTCHA_PAGE_URL).toBe(PAGE);
    expect(captchaPageUrl('1x00000000000000000000AA', 'dark')).toBe(`${PAGE}?sitekey=1x00000000000000000000AA&theme=dark`);
    expect(captchaPageUrl('0x4AAAAAAABkMYinukE8nzYS', 'light')).toBe(`${PAGE}?sitekey=0x4AAAAAAABkMYinukE8nzYS&theme=light`);
  });

  test('the key is encoded, so it can never add a parameter', () => {
    expect(captchaPageUrl('a&theme=x', 'light')).toBe(`${PAGE}?sitekey=a%26theme%3Dx&theme=light`);
  });
});

describe('isAllowedNavigation', () => {
  test.each([
    [PAGE],
    [`${PAGE}?sitekey=1x00000000000000000000AA&theme=light`],
    ['https://aabv21.github.io/dressing-room-app/'],
    ['https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'],
    ['https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/turnstile/if/ov2/av0/rcv/abc/1x00000000000000000000AA/light/fbE/new/normal/auto/'],
    ['about:blank'],
    ['about:srcdoc'],
  ])('lets %s load', (url) => {
    expect(isAllowedNavigation(url)).toBe(true);
  });

  test.each([
    ['http://aabv21.github.io/dressing-room-app/captcha.html'],
    ['https://aabv21.github.io/dressing-room-privacy/'],
    ['https://aabv21.github.io/'],
    ['https://aabv21.github.io.evil.example/captcha.html'],
    ['https://aabv21.github.io@evil.example/'],
    ['https://challenges.cloudflare.com@evil.example/'],
    ['https://challenges.cloudflare.com.evil.example/'],
    ['https://www.cloudflare.com/privacypolicy/'],
    ['https://example.com/'],
    ['intent://scan/#Intent;scheme=zxing;end'],
    ['market://details?id=com.example'],
    ['javascript:alert(1)'],
    ['file:///data/data/com.aabv21.dressingroom/'],
    ['data:text/html,<p>hi</p>'],
    ['about:blank#x'],
    [''],
  ])('blocks %s', (url) => {
    expect(isAllowedNavigation(url)).toBe(false);
  });
});

describe('parseCaptchaMessage', () => {
  const from = `${PAGE}?sitekey=1x00000000000000000000AA&theme=light`;

  test('a typed token, error or expiry from the page', () => {
    expect(parseCaptchaMessage(from, JSON.stringify({ type: 'token', token: TOKEN }))).toEqual({ type: 'token', token: TOKEN });
    expect(parseCaptchaMessage(from, JSON.stringify({ type: 'error', reason: 'load' }))).toEqual({ type: 'error', reason: 'load' });
    expect(parseCaptchaMessage(from, JSON.stringify({ type: 'error', reason: 'widget' }))).toEqual({ type: 'error', reason: 'widget' });
    expect(parseCaptchaMessage(from, JSON.stringify({ type: 'expired' }))).toEqual({ type: 'expired' });
  });

  test("an error with no reason, or one the app doesn't know, counts as the widget's", () => {
    expect(parseCaptchaMessage(from, JSON.stringify({ type: 'error' }))).toEqual({ type: 'error', reason: 'widget' });
    expect(parseCaptchaMessage(from, JSON.stringify({ type: 'error', reason: 'other' }))).toEqual({ type: 'error', reason: 'widget' });
  });

  test("from Android's WebView, which names only the posting frame's origin", () => {
    expect(parseCaptchaMessage('https://aabv21.github.io', JSON.stringify({ type: 'token', token: TOKEN }))).toEqual({
      type: 'token',
      token: TOKEN,
    });
  });

  test('a bare token-shaped string from the page', () => {
    expect(parseCaptchaMessage(from, TOKEN)).toEqual({ type: 'token', token: TOKEN });
    expect(parseCaptchaMessage(`${PAGE}#done`, TOKEN)).toEqual({ type: 'token', token: TOKEN });
  });

  test.each([
    ['https://challenges.cloudflare.com/cdn-cgi/challenge-platform/'],
    ['https://challenges.cloudflare.com'],
    ['https://aabv21.github.io/'],
    ['https://aabv21.github.io.evil.example'],
    ['http://aabv21.github.io'],
    ['https://aabv21.github.io/dressing-room-privacy/'],
    ['https://aabv21.github.io/dressing-room-app/captcha.html.evil.example/'],
    ['https://evil.example/dressing-room-app/captcha.html'],
    ['about:blank'],
  ])('nothing from %s', (url) => {
    expect(parseCaptchaMessage(url, TOKEN)).toBeNull();
    expect(parseCaptchaMessage(url, JSON.stringify({ type: 'token', token: TOKEN }))).toBeNull();
  });

  test.each([
    ['too short', 'abc.def'],
    ['too long', 'a'.repeat(2049)],
    ['with spaces', 'XXXX DUMMY TOKEN XXXX'],
    ['markup', '<script>alert(1)</script>'],
    ['an unknown type', JSON.stringify({ type: 'ready' })],
    ['a typed token without a token', JSON.stringify({ type: 'token' })],
    ['a typed token with a malformed token', JSON.stringify({ type: 'token', token: 'x y' })],
    ['a typed token with a number', JSON.stringify({ type: 'token', token: 12345678901234567 })],
    ['an array', JSON.stringify([{ type: 'token', token: TOKEN }])],
    ['null', 'null'],
    ['broken JSON', '{"type":'],
    ['an empty string', ''],
  ])('nothing for %s', (_name, data) => {
    expect(parseCaptchaMessage(from, data)).toBeNull();
  });
});
