/** @jest-environment node */
// supabase/functions/_shared/__tests__/polls.test.ts
import { createHash, createHmac } from 'node:crypto';

import {
  allowedOrigins,
  clientNetwork,
  corsHeaders,
  ipHash,
  newPollToken,
  PAGE_ORIGIN,
  POLL_TOKEN,
  pollTokenHash,
} from '../polls.ts';

describe('the link token', () => {
  test('is 22 base64url characters, 128 random bits, new each time', () => {
    const tokens = new Set(Array.from({ length: 50 }, () => newPollToken()));
    expect(tokens.size).toBe(50);
    for (const token of tokens) {
      expect(token).toMatch(POLL_TOKEN);
      expect(Buffer.from(token, 'base64url')).toHaveLength(16);
    }
  });

  test.each([['short'], ['a'.repeat(23)], ['abc+def/ghi=jklmnopqrs'], ['ñ'.repeat(22)], ['']])('rejects %p', (value) => {
    expect(POLL_TOKEN.test(value)).toBe(false);
  });

  test('is stored as the hex SHA-256 of its text', async () => {
    const token = 'AAAAAAAAAAAAAAAAAAAAAA';
    expect(await pollTokenHash(token)).toBe(createHash('sha256').update(token, 'utf8').digest('hex'));
  });
});

describe('the voter network', () => {
  const headers = (values: Record<string, string>): Headers => new Headers(values);
  const v4 = (ip: string) => ({ hourly: ip, perPoll: ip, source: 'cf' });

  test("Cloudflare's address, which Cloudflare sets from the connection", () => {
    expect(clientNetwork(headers({ 'cf-connecting-ip': '203.0.113.7' }))).toEqual(v4('203.0.113.7'));
  });

  test('x-forwarded-for is never read: its first entries are whatever the client wrote', () => {
    expect(clientNetwork(headers({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '6.6.6.6, 198.51.100.1' }))).toEqual(v4('203.0.113.7'));
    expect(clientNetwork(headers({ 'x-forwarded-for': '6.6.6.6' }))).toEqual({ hourly: 'unknown', perPoll: 'unknown', source: 'none' });
    expect(clientNetwork(headers({ 'x-forwarded-for': '6.6.6.6, 198.51.100.1', 'x-real-ip': '6.6.6.7' }))).toEqual({
      hourly: 'unknown',
      perPoll: 'unknown',
      source: 'none',
    });
  });

  test.each([
    ['nothing', {}],
    ['a word', { 'cf-connecting-ip': 'not an address' }],
    ['a multi-hop list', { 'cf-connecting-ip': '203.0.113.7, 198.51.100.1' }],
    ['an address with a port', { 'cf-connecting-ip': '203.0.113.7:443' }],
    ['an octet over 255', { 'cf-connecting-ip': '203.0.113.256' }],
    ['an overlong value', { 'cf-connecting-ip': `1.1.1.1${'1'.repeat(60)}` }],
    ['an IPv6 with too many groups', { 'cf-connecting-ip': '1:2:3:4:5:6:7:8:9' }],
  ])('%s: the one shared "unknown" bucket, under the same limits', (_label, values) => {
    expect(clientNetwork(headers(values))).toEqual({ hourly: 'unknown', perPoll: 'unknown', source: 'none' });
  });

  test('an IPv6 address counts as its /64 an hour and its /56 in one poll, so a subscriber can’t rotate through its prefix', () => {
    expect(clientNetwork(headers({ 'cf-connecting-ip': '2001:db8:85a3:8d3:1319:8a2e:370:7348' }))).toEqual({
      hourly: '2001:db8:85a3:8d3::/64',
      perPoll: '2001:db8:85a3:800::/56',
      source: 'cf',
    });
    expect(clientNetwork(headers({ 'cf-connecting-ip': '2001:DB8:85a3:08ff::1' }))).toEqual({
      hourly: '2001:db8:85a3:8ff::/64',
      perPoll: '2001:db8:85a3:800::/56',
      source: 'cf',
    });
    expect(clientNetwork(headers({ 'cf-connecting-ip': '2001:db8::1' }))).toEqual({ hourly: '2001:db8:0:0::/64', perPoll: '2001:db8:0:0::/56', source: 'cf' });
    expect(clientNetwork(headers({ 'cf-connecting-ip': '::ffff:203.0.113.7' }))).toEqual(v4('203.0.113.7'));
  });

  test("hashes the address with a salt as HMAC-SHA-256, so the address never leaves the function", async () => {
    const salt = 'ab'.repeat(32);
    expect(await ipHash(salt, '203.0.113.7')).toBe(createHmac('sha256', Buffer.from(salt, 'hex')).update('203.0.113.7').digest('hex'));
    expect(await ipHash(salt, '203.0.113.7')).not.toBe(await ipHash('cd'.repeat(32), '203.0.113.7'));
  });
});

describe('the origins the page may call from', () => {
  test('the GitHub Pages site only, by default', () => {
    expect(PAGE_ORIGIN).toBe('https://aabv21.github.io');
    expect(allowedOrigins('')).toEqual(['https://aabv21.github.io']);
  });

  test.each([['http://127.0.0.1:54497'], ['http://localhost:8080']])('adds a local origin %s from local config', (origin) => {
    expect(allowedOrigins(origin)).toEqual(['https://aabv21.github.io', origin]);
  });

  test.each([['https://evil.example'], ['http://10.0.0.1:80'], ['http://127.0.0.1'], ['http://127.0.0.1:54497/'], ['null'], ['*']])(
    'never a non-loopback or malformed local origin (%s), even if one leaks into config',
    (origin) => {
      expect(allowedOrigins(origin)).toEqual(['https://aabv21.github.io']);
    },
  );

  test('answer headers name the one origin, vary on it, and allow only POST with a JSON body', () => {
    expect(corsHeaders('https://aabv21.github.io')).toEqual({
      'access-control-allow-origin': 'https://aabv21.github.io',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '600',
      vary: 'Origin',
    });
  });
});
