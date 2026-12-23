// `web/captcha.html`, the page the sheet loads: its CSP pins its one inline script and style by hash, and
// its script, run here against a fake window, speaks the protocol `parseCaptchaMessage` reads.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

import { parseCaptchaMessage } from '../captchaPage';

const WEB = join(__dirname, '..', '..', '..', '..', 'web');
const html = readFileSync(join(WEB, 'captcha.html'), 'utf8');
const PAGE = 'https://aabv21.github.io/dressing-room-app/captcha.html';
const API = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileLoad';

const inner = (pattern: RegExp, source: string): string[] => [...source.matchAll(pattern)].map((match) => match[1] ?? '');
// Any case and any attributes, so a second tag (`<SCRIPT>`, `<script src>`) fails the one-of-each check.
const scripts = (source: string): string[] => inner(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi, source);
const styles = (source: string): string[] => inner(/<style\b[^>]*>([\s\S]*?)<\/style\b[^>]*>/gi, source);
const hashOf = (text: string): string => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
const cspOf = (source: string): string | undefined =>
  /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(source)?.[1];

type Rendered = { selector: string; options: Record<string, unknown> };
type FakeScript = { src: string; async: boolean; onerror: (() => void) | null };

/** Runs the page's script with `search` as its query; `bridge: false` opens it outside the app. */
function openPage(search: string, bridge = true) {
  const posted: string[] = [];
  const appended: FakeScript[] = [];
  const rendered: Rendered[] = [];
  const window: Record<string, unknown> = {
    location: { search },
    turnstile: {
      render: (selector: string, options: Record<string, unknown>) => {
        rendered.push({ selector, options });
        return 'widget-1';
      },
    },
  };
  if (bridge) window.ReactNativeWebView = { postMessage: (message: string) => posted.push(message) };
  const document = {
    createElement: (tag: string): FakeScript => {
      expect(tag).toBe('script');
      return { src: '', async: false, onerror: null };
    },
    head: { appendChild: (script: FakeScript) => appended.push(script) },
  };
  const [script] = scripts(html);
  vm.runInContext(script ?? '', vm.createContext({ window, document, URLSearchParams }));
  const load = (): void => {
    (window.onTurnstileLoad as () => void)();
  };
  const option = (name: string): ((...args: unknown[]) => unknown) =>
    new Map(Object.entries(rendered[0]?.options ?? {})).get(name) as (...args: unknown[]) => unknown;
  const messages = () => posted.map((data) => parseCaptchaMessage(PAGE, data));
  return { posted, appended, rendered, load, option, messages };
}

describe('the page and its CSP', () => {
  test('one inline script and one inline style, no external script tag and no inline handlers or styles', () => {
    expect(scripts(html)).toHaveLength(1);
    expect(styles(html)).toHaveLength(1);
    expect(html).not.toMatch(/<script[^>]*\bsrc=/);
    expect(html).not.toMatch(/\son[a-z]+=/i);
    expect(html).not.toMatch(/\sstyle=/i);
  });

  test('allows only its own pinned code and Cloudflare challenges, nothing else', () => {
    const [script = '', style = ''] = [scripts(html)[0], styles(html)[0]];
    expect(cspOf(html)).toBe(
      [
        "default-src 'none'",
        `script-src ${hashOf(script)} https://challenges.cloudflare.com`,
        `style-src ${hashOf(style)}`,
        'frame-src https://challenges.cloudflare.com',
        'connect-src https://challenges.cloudflare.com',
        "base-uri 'none'",
        "form-action 'none'",
      ].join('; '),
    );
  });

  test('index.html runs nothing and loads nothing', () => {
    const index = readFileSync(join(WEB, 'index.html'), 'utf8');
    expect(index).not.toMatch(/<script/i);
    expect(cspOf(index)).toBe("default-src 'none'; base-uri 'none'; form-action 'none'");
  });
});

describe("the page's script", () => {
  test("loads Turnstile's api.js from Cloudflare, explicitly rendered", () => {
    const page = openPage('?sitekey=1x00000000000000000000AA&theme=dark');
    expect(page.appended).toHaveLength(1);
    expect(page.appended[0]?.src).toBe(API);
    expect(page.appended[0]?.async).toBe(true);
    expect(page.rendered).toHaveLength(0);
  });

  test('renders the widget with the site key and theme, no retry and no feedback form', () => {
    const page = openPage('?sitekey=1x00000000000000000000AA&theme=dark');
    page.load();
    expect(page.rendered).toHaveLength(1);
    expect(page.rendered[0]?.selector).toBe('#widget');
    expect(page.rendered[0]?.options).toMatchObject({
      sitekey: '1x00000000000000000000AA',
      theme: 'dark',
      size: 'flexible',
      retry: 'never',
      'feedback-enabled': false,
    });
  });

  test('posts the token, an error and an expiry as the messages the app accepts', () => {
    const page = openPage('?sitekey=1x00000000000000000000AA&theme=light');
    page.load();
    page.option('callback')('XXXX.DUMMY.TOKEN.XXXX');
    page.option('error-callback')('300030');
    page.option('expired-callback')();
    expect(page.messages()).toEqual([
      { type: 'token', token: 'XXXX.DUMMY.TOKEN.XXXX' },
      { type: 'error', reason: 'widget' },
      { type: 'expired' },
    ]);
    expect(JSON.parse(page.posted[1] ?? '')).toEqual({ type: 'error', reason: 'widget' });
  });

  test('tells Turnstile an error is handled, so it never throws on the page', () => {
    const page = openPage('?sitekey=1x00000000000000000000AA&theme=light');
    page.load();
    expect(page.option('error-callback')('110200')).toBe(true);
  });

  test('api.js failing to load (offline) posts a load error, which the app reads as "check your internet"', () => {
    const page = openPage('?sitekey=1x00000000000000000000AA&theme=light');
    page.appended[0]?.onerror?.();
    expect(page.posted.map((data) => JSON.parse(data) as unknown)).toEqual([{ type: 'error', reason: 'load' }]);
  });

  test.each([['?theme=light'], ['?sitekey=short&theme=light'], ['?sitekey=1x000000%22%3E%3Cb%3E&theme=light']])(
    'a missing or malformed site key (%s) posts an error and loads nothing',
    (search) => {
      const page = openPage(search);
      expect(page.appended).toHaveLength(0);
      expect(page.posted.map((data) => JSON.parse(data) as unknown)).toEqual([{ type: 'error', reason: 'widget' }]);
    },
  );

  test.each([['purple'], [''], ['DARK']])('an unknown theme (%p) falls back to auto', (theme) => {
    const page = openPage(`?sitekey=1x00000000000000000000AA&theme=${theme}`);
    page.load();
    expect(page.rendered[0]?.options.theme).toBe('auto');
  });

  test('opened outside the app it still renders, and posts nowhere', () => {
    const page = openPage('?sitekey=1x00000000000000000000AA&theme=light', false);
    page.load();
    expect(() => page.option('callback')('XXXX.DUMMY.TOKEN.XXXX')).not.toThrow();
    expect(page.posted).toEqual([]);
  });
});
