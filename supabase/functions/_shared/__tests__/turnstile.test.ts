/** @jest-environment node */
// supabase/functions/_shared/__tests__/turnstile.test.ts
import { TURNSTILE_VERIFY_URL, verifyTurnstile } from '../turnstile.ts';
import { fakeFetch, hanging, json } from './fakeRest.ts';

const { jest } = import.meta;

describe('verifyTurnstile', () => {
  test("posts the secret and the token to Cloudflare's siteverify as a form", async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { success: true, action: 'poll_vote' }));
    await expect(verifyTurnstile(fetch, 'secret-key', 'token-1', 'poll_vote')).resolves.toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.href).toBe(TURNSTILE_VERIFY_URL);
    expect(calls[0]?.url.href).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(calls[0]?.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(Object.fromEntries(new URLSearchParams(calls[0]?.body ?? ''))).toEqual({ secret: 'secret-key', response: 'token-1' });
  });

  test.each([
    ['a failed check', json(200, { success: false, 'error-codes': ['invalid-input-response'] })],
    ['a token solved for another action', json(200, { success: true, action: 'login' })],
    ['an error answer', json(500, { success: true, action: 'poll_vote' })],
    ['an answer that is not JSON', new Response('<html>', { status: 200 })],
  ])('false on %s', async (_label, answer) => {
    const { fetch } = fakeFetch(() => answer.clone());
    await expect(verifyTurnstile(fetch, 'secret-key', 'token-1', 'poll_vote')).resolves.toBe(false);
  });

  test('false, never a throw, when Cloudflare is unreachable or hangs', async () => {
    const down = fakeFetch(() => Promise.reject(new TypeError('network')));
    await expect(verifyTurnstile(down.fetch, 's', 't', 'poll_vote')).resolves.toBe(false);
    jest.useFakeTimers();
    try {
      const stuck = fakeFetch(hanging);
      const result = verifyTurnstile(stuck.fetch, 's', 't', 'poll_vote');
      await jest.advanceTimersByTimeAsync(5_000);
      await expect(result).resolves.toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  test('false without asking when the token is empty or oversized', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { success: true, action: 'poll_vote' }));
    await expect(verifyTurnstile(fetch, 's', '', 'poll_vote')).resolves.toBe(false);
    await expect(verifyTurnstile(fetch, 's', 'x'.repeat(2049), 'poll_vote')).resolves.toBe(false);
    expect(calls).toHaveLength(0);
  });
});
