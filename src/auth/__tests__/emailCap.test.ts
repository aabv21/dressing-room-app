// Sign-up and the password reset against a REAL supabase-js client, its fetch answering with
// GoTrue v2.197.0's own 429 bodies, so the code and message read are what supabase-js really gives.
jest.mock('../../lib/supabase', () => ({
  supabase: {},
  clearPersistedAuth: jest.fn(),
}));

import { createClient } from '@supabase/supabase-js';

import type { Database } from '../../lib/database.types';
import { requestPasswordReset, resendSignUpCode, signUpWithEmail } from '../emailAuth';

// GoTrue's `internal/api/mail.go`: the hourly cap (`[auth.rate_limit].email_sent`) and the
// per-address resend window (`[auth.email].max_frequency`) share the code.
const CAP = { code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' };
const WINDOW = { code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 42 seconds.' };

function clientAnswering(body: { code: string; message: string }) {
  const paths: string[] = [];
  const fetch = jest.fn((input: RequestInfo | URL) => {
    paths.push(new URL(input instanceof Request ? input.url : String(input)).pathname);
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 429,
        headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' },
      }),
    );
  });
  const client = createClient<Database>('http://127.0.0.1:54421', 'anon-key', {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch },
  });
  return { client, paths };
}

describe('sign-up', () => {
  test('at the hourly email cap, which sends nothing, says to try again in a while', async () => {
    const { client, paths } = clientAnswering(CAP);

    expect(await signUpWithEmail('ana@example.com', 'Password123!', client)).toEqual({
      ok: false,
      error: 'auth.error.tooManyEmails',
    });
    expect(paths).toEqual(['/auth/v1/signup']);
  });

  test("inside the address's resend window, says to try again in a moment", async () => {
    const { client } = clientAnswering(WINDOW);

    expect(await signUpWithEmail('ana@example.com', 'Password123!', client)).toEqual({
      ok: false,
      error: 'auth.error.rateLimited',
    });
  });
});

describe('a new sign-up code', () => {
  test('at the hourly email cap, which sends nothing, says too many emails like sign-up', async () => {
    const { client, paths } = clientAnswering(CAP);

    expect(await resendSignUpCode('ana@example.com', client)).toEqual({ ok: false, error: 'auth.error.tooManyEmails' });
    expect(paths).toEqual(['/auth/v1/resend']);
  });

  test("inside the address's resend window, reads as sent: a code went out moments ago", async () => {
    const { client } = clientAnswering(WINDOW);

    expect(await resendSignUpCode('ana@example.com', client)).toEqual({ ok: true });
  });
});

describe('password reset', () => {
  test('at the hourly email cap, says too many codes rather than "sent"', async () => {
    const { client, paths } = clientAnswering(CAP);

    expect(await requestPasswordReset('ana@example.com', client)).toEqual({ ok: false, error: 'auth.error.tooManyCodes' });
    expect(paths).toEqual(['/auth/v1/recover']);
  });

  test("inside the address's resend window, reads as sent: a code went out moments ago", async () => {
    const { client } = clientAnswering(WINDOW);

    expect(await requestPasswordReset('ana@example.com', client)).toEqual({ ok: true });
  });
});
