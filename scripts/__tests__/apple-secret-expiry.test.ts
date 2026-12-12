/** @jest-environment node */
// scripts/__tests__/apple-secret-expiry.test.ts
import { runSecretExpiry, secretExpiry, WARN_DAYS } from '../apple-secret-expiry.ts';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const DAY_S = 86_400;
const SERVICES_ID = 'com.example.dressingroom.web';

const segment = (value: unknown): string => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
/** A client secret shaped like the one the Apple provider takes: ES256, issued by the team for the Services ID. */
const secret = (claims: Record<string, unknown>): string =>
  `${segment({ alg: 'ES256', kid: 'KEY1234567' })}.${segment({
    iss: 'TEAM123456',
    aud: 'https://appleid.apple.com',
    sub: SERVICES_ID,
    iat: NOW / 1000,
    ...claims,
  })}.c2lnbmF0dXJl`;

const IN_180_DAYS = secret({ exp: NOW / 1000 + 180 * DAY_S });

describe('secretExpiry', () => {
  test("reads the expiry, the days left and the client id it was signed for", () => {
    expect(secretExpiry(IN_180_DAYS, NOW)).toEqual({ expiresAt: '2027-06-10T12:00:00.000Z', daysLeft: 180, subject: SERVICES_ID });
  });

  test('counts only whole days left', () => {
    expect(secretExpiry(secret({ exp: NOW / 1000 + DAY_S - 1 }), NOW)).toMatchObject({ daysLeft: 0 });
    expect(secretExpiry(secret({ exp: NOW / 1000 - 1 }), NOW)).toMatchObject({ daysLeft: -1 });
  });

  test.each([
    ['not a JWT', 'eyJhbGciOiJFUzI1NiJ9.only-two'],
    ['a payload that is not JSON', `${segment({ alg: 'ES256' })}.bm90IGpzb24.c2ln`],
    ['no exp', secret({ exp: undefined })],
    ['an exp that is not a number', secret({ exp: '2027-06-10' })],
    ['a token for something other than Apple', secret({ exp: NOW / 1000 + DAY_S, aud: 'https://example.com' })],
  ])('refuses %s without echoing it', (_name, jwt) => {
    const result = secretExpiry(jwt, NOW);
    expect(result).toEqual({ error: expect.any(String) as string });
    expect(JSON.stringify(result)).not.toContain(jwt);
  });
});

describe('runSecretExpiry', () => {
  function run(args: string[], stdin = ''): Promise<{ code: number; lines: string[] }> {
    const lines: string[] = [];
    return runSecretExpiry({
      args,
      readStdin: () => Promise.resolve(stdin),
      log: (line) => {
        lines.push(line);
      },
      now: NOW,
    }).then((code) => ({ code, lines }));
  }

  test('takes the secret from stdin, trimmed, and never prints it', async () => {
    const { code, lines } = await run([], `  ${IN_180_DAYS}\n`);

    expect(code).toBe(0);
    expect(lines).toEqual([
      'Apple client secret for com.example.dressingroom.web',
      'expires 2027-06-10T12:00:00.000Z (180 days left)',
    ]);
    expect(lines.join('\n')).not.toContain(IN_180_DAYS);
  });

  test('takes it as the one argument too', async () => {
    const { code, lines } = await run([IN_180_DAYS]);

    expect(code).toBe(0);
    expect(lines[1]).toBe('expires 2027-06-10T12:00:00.000Z (180 days left)');
  });

  test(`warns under ${String(WARN_DAYS)} days, and fails once expired`, async () => {
    expect(WARN_DAYS).toBe(30);
    const soon = await run([secret({ exp: NOW / 1000 + 12 * DAY_S })]);
    expect(soon.code).toBe(0);
    expect(soon.lines.at(-1)).toBe('renew it now: Sign in with Apple on Android stops working when it expires');

    const expired = await run([secret({ exp: NOW / 1000 - 2 * DAY_S })]);
    expect(expired.code).toBe(1);
    expect(expired.lines).toContain('expired 2026-12-10T12:00:00.000Z: Sign in with Apple on Android is broken until a new one is set');
  });

  test('fails with a message, never the input, for something unreadable', async () => {
    const { code, lines } = await run(['not-a-secret']);

    expect(code).toBe(1);
    expect(lines.join('\n')).toMatch(/^apple:secret-expiry: /);
    expect(lines.join('\n')).not.toContain('not-a-secret');
  });

  test('explains its usage with nothing to read, or more than one argument', async () => {
    for (const args of [[], ['a', 'b']]) {
      const { code, lines } = await run(args);
      expect(code).toBe(1);
      expect(lines.join('\n')).toContain('usage: pbpaste | pnpm apple:secret-expiry');
    }
  });
});
