// The trust boundary between the app and `web/captcha.html`: where its WebView may go and which messages
// count as the page's (docs/red-team.md#sign-up-and-sign-in-captcha).
import { isRecord } from '../../../supabase/functions/_shared/guards.ts';
import type { ColorScheme } from '../../ui/useTheme';

const PAGES_ORIGIN = 'https://aabv21.github.io';
const SITE = `${PAGES_ORIGIN}/dressing-room-app/`;

/** Served from `web/` by `.github/workflows/pages.yml`. Turnstile's widget is bound to this hostname. */
export const CAPTCHA_PAGE_URL = `${SITE}captcha.html`;

/** This repo's Pages site and Turnstile's challenge frames; Cloudflare's mobile guide adds the blank frames. */
const ALLOWED_PREFIXES = [SITE, 'https://challenges.cloudflare.com/'] as const;
const ALLOWED_FRAMES: ReadonlySet<string> = new Set(['about:blank', 'about:srcdoc']);

/** A Turnstile response: base64-ish, at most 2,048 characters (the siteverify limit). */
const TOKEN_SHAPE = /^[\w.+/=-]{16,2048}$/;

/** `load`: the page couldn't fetch Turnstile (the network); `widget`: Turnstile itself refused (the key or hostname). */
export type CaptchaMessage =
  | { type: 'token'; token: string }
  | { type: 'error'; reason: 'load' | 'widget' }
  | { type: 'expired' };

export function captchaPageUrl(siteKey: string, theme: ColorScheme): string {
  return `${CAPTCHA_PAGE_URL}?sitekey=${encodeURIComponent(siteKey)}&theme=${theme}`;
}

/** Everything else is blocked, never handed to the phone's browser or another app. */
export function isAllowedNavigation(url: string): boolean {
  return ALLOWED_FRAMES.has(url) || ALLOWED_PREFIXES.some((prefix) => url.startsWith(prefix));
}

const pageOf = (url: string): string => url.split(/[?#]/, 1)[0] ?? '';

/**
 * The page's message, or null when it came from anywhere else or isn't one of the three shapes. `url` is
 * the posting frame's URL (iOS, older Android WebViews) or only its origin (Android's message listener).
 */
export function parseCaptchaMessage(url: string, data: string): CaptchaMessage | null {
  if (url !== PAGES_ORIGIN && pageOf(url) !== CAPTCHA_PAGE_URL) return null;
  if (TOKEN_SHAPE.test(data)) return { type: 'token', token: data };
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(message) || Array.isArray(message)) return null;
  if (message.type === 'token') {
    return typeof message.token === 'string' && TOKEN_SHAPE.test(message.token) ? { type: 'token', token: message.token } : null;
  }
  if (message.type === 'error') return { type: 'error', reason: message.reason === 'load' ? 'load' : 'widget' };
  if (message.type === 'expired') return { type: 'expired' };
  return null;
}
