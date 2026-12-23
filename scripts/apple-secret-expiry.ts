// `pnpm apple:secret-expiry`: when the Apple provider's client-secret JWT expires (docs/owner-runbook.md, "Sign in
// with Apple on Android"). The JWT comes from stdin or the one argument, never a file or the environment.

import { pathToFileURL } from 'node:url';

import { APPLE_AUDIENCE } from '../supabase/functions/_shared/apple.ts';
import { isRecord } from '../supabase/functions/_shared/guards.ts';

/** Under this many days left, the check asks for a new secret now. */
export const WARN_DAYS = 30;

const DAY_MS = 86_400_000;
const USAGE = 'usage: pbpaste | pnpm apple:secret-expiry   (or pass the JWT as the one argument; stdin keeps it out of shell history)';

export type SecretExpiry = { expiresAt: string; daysLeft: number; subject: string | null };

/** The payload of a three-part JWT, or null; the signature isn't checked, only the claims are read. */
function payloadOf(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(parts[1] ?? '', 'base64url').toString('utf8'));
    return isRecord(claims) ? claims : null;
  } catch {
    return null;
  }
}

/** When `jwt` expires and which client id it was signed for; an error that never repeats the input. */
export function secretExpiry(jwt: string, now: number): SecretExpiry | { error: string } {
  const claims = payloadOf(jwt);
  if (claims === null) return { error: 'that is not a JWT (three base64url parts with a JSON payload)' };
  if (claims.aud !== APPLE_AUDIENCE) return { error: `that JWT is not an Apple client secret (its aud is not ${APPLE_AUDIENCE})` };
  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp)) return { error: 'that JWT has no numeric exp claim' };
  const expiresMs = claims.exp * 1000;
  return {
    expiresAt: new Date(expiresMs).toISOString(),
    daysLeft: Math.floor((expiresMs - now) / DAY_MS),
    subject: typeof claims.sub === 'string' ? claims.sub : null,
  };
}

export type SecretExpiryIo = {
  args: readonly string[];
  /** All of stdin, or '' when it's a terminal. */
  readStdin: () => Promise<string>;
  log: (line: string) => void;
  now: number;
};

/** 0 while the secret is good (a warning under `WARN_DAYS`), 1 when it's expired, unreadable or missing. */
export async function runSecretExpiry({ args, readStdin, log, now }: SecretExpiryIo): Promise<number> {
  if (args.length > 1) {
    log(USAGE);
    return 1;
  }
  const jwt = (args[0] ?? (await readStdin())).trim();
  if (jwt === '') {
    log(USAGE);
    return 1;
  }
  const result = secretExpiry(jwt, now);
  if ('error' in result) {
    log(`apple:secret-expiry: ${result.error}`);
    return 1;
  }
  log(`Apple client secret for ${result.subject ?? '(no sub claim)'}`);
  if (result.daysLeft < 0) {
    log(`expired ${result.expiresAt}: Sign in with Apple on Android is broken until a new one is set`);
    return 1;
  }
  log(`expires ${result.expiresAt} (${String(result.daysLeft)} days left)`);
  if (result.daysLeft < WARN_DAYS) log('renew it now: Sign in with Apple on Android stops working when it expires');
  return 0;
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) text += String(chunk);
  return text;
}

// Guard the entry point so importing this module (e.g. from tests) has no side effects.
const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href) {
  void runSecretExpiry({
    args: process.argv.slice(2),
    readStdin,
    log: (line) => {
      console.log(line);
    },
    now: Date.now(),
  }).then((code) => {
    process.exitCode = code;
  });
}
