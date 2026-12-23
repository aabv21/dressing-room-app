// The poll functions' shared rules: the link's token and its hash, the voter's network and its salted
// hash, and the origins the public page may call from (docs/api.md#poll-public, docs/red-team.md#polls-by-link).

import { toBase64 } from './base64.ts';

export { POLL_TOKEN } from './pollRules.ts';

/** The GitHub Pages site that serves `web/poll/`. */
export const PAGE_ORIGIN = 'https://aabv21.github.io';

/** A local origin is honored only in this shape, so a value leaking into hosted config can't admit a real site. */
const LOOPBACK_ORIGIN = /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/;

const OCTET = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const HEXTET = /^[0-9a-f]{1,4}$/;
/** Cloudflare's own ceiling for an address in its header is far below this. */
const IP_MAX = 45;

const encoder = new TextEncoder();

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const fromHex = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from({ length: text.length / 2 }, (_, index) => Number.parseInt(text.slice(index * 2, index * 2 + 2), 16));

/** 128 random bits for a new link. */
export function newPollToken(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(16))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** What the database stores and looks a token up by: the hex SHA-256 of its text. */
export async function pollTokenHash(token: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(token)));
}

const isIpv4 = (value: string): boolean => {
  const octets = value.split('.');
  return octets.length === 4 && octets.every((octet) => OCTET.test(octet));
};

/** An IPv6 address's first four groups, expanded, or null when it isn't one. */
function ipv6Head(value: string): number[] | null {
  const halves = value.toLowerCase().split('::');
  if (halves.length > 2) return null;
  const [head = '', tail = ''] = halves;
  const before = head === '' ? [] : head.split(':');
  const after = tail === '' ? [] : tail.split(':');
  if (![...before, ...after].every((group) => HEXTET.test(group))) return null;
  const fill = 8 - before.length - after.length;
  if (halves.length === 2 ? fill < 1 : fill !== 0) return null;
  const groups = [...before, ...Array.from({ length: Math.max(fill, 0) }, () => '0'), ...after];
  return groups.slice(0, 4).map((group) => Number.parseInt(group, 16));
}

const prefix = (groups: readonly number[], bits: 56 | 64): string => {
  const kept = bits === 64 ? groups : [...groups.slice(0, 3), (groups[3] ?? 0) & 0xff00];
  return `${kept.map((group) => group.toString(16)).join(':')}::/${String(bits)}`;
};

type Buckets = { hourly: string; perPoll: string };

/**
 * An address's buckets: an IPv4 address itself (also when IPv4-mapped); an IPv6 one's /64 for the hourly cap and its
 * /56 for the per-poll cap, since a subscriber usually holds a /56 or more and could rotate through its /64s.
 */
function bucketsOf(value: string): Buckets | null {
  if (value.length > IP_MAX) return null;
  if (isIpv4(value)) return { hourly: value, perPoll: value };
  const mapped = /^::ffff:([\d.]+)$/i.exec(value)?.[1];
  if (mapped !== undefined) return isIpv4(mapped) ? { hourly: mapped, perPoll: mapped } : null;
  const groups = value.includes(':') ? ipv6Head(value) : null;
  return groups === null ? null : { hourly: prefix(groups, 64), perPoll: prefix(groups, 56) };
}

/**
 * The voter's network: Cloudflare's `cf-connecting-ip`, which Cloudflare sets from the connection to its edge, as
 * its buckets; anything else (no header, a list, a malformed value) is the one shared `unknown` bucket, under the
 * same limits. `x-forwarded-for` is never read: its first entries are the client's to write. `source` is logged,
 * never the address (docs/red-team.md#polls-by-link).
 */
export function clientNetwork(headers: Headers): Buckets & { source: 'cf' | 'none' } {
  const buckets = bucketsOf(headers.get('cf-connecting-ip')?.trim() ?? '');
  return buckets === null ? { hourly: 'unknown', perPoll: 'unknown', source: 'none' } : { ...buckets, source: 'cf' };
}

/** HMAC-SHA-256 of the address under the day's salt (both hex): the address never leaves the function. */
export async function ipHash(saltHex: string, ip: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', fromHex(saltHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(ip)));
}

/** The page's origin, plus `localOrigin` when it is a loopback origin (local config only). */
export function allowedOrigins(localOrigin: string): string[] {
  return LOOPBACK_ORIGIN.test(localOrigin) ? [PAGE_ORIGIN, localOrigin] : [PAGE_ORIGIN];
}

export function corsHeaders(origin: string): Record<string, string> {
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}
