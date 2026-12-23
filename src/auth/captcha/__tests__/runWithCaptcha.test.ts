import type { AuthErrorKey } from '../../errors';
import { CAPTCHA_CANCELLED, runWithCaptcha, type CaptchaDeps } from '../runWithCaptcha';

type Outcome = { ok: true } | { ok: false; error: AuthErrorKey };

const OK: Outcome = { ok: true };
const REFUSED: Outcome = { ok: false, error: 'auth.error.captcha' };
const KEY = '1x00000000000000000000AA';

/** A fake sheet that answers each `solve` with the next token, or null for a cancel. */
function deps(siteKey: string | null, answers: (string | null)[], refreshed: string | null = siteKey) {
  const queue = [...answers];
  const fake = {
    siteKey: jest.fn(() => Promise.resolve(siteKey)),
    refreshSiteKey: jest.fn(() => Promise.resolve(refreshed)),
    solve: jest.fn<Promise<string | null | undefined>, [string]>(() => Promise.resolve(queue.shift() ?? null)),
  };
  return fake satisfies CaptchaDeps;
}

/** The covered Auth call: records the token it got and answers `answer(token)`. */
const covered = (answer: (token: string | undefined) => Outcome) =>
  jest.fn((token: string | undefined) => Promise.resolve(answer(token)));

test('with no site key it calls straight through with no token and never shows the check', async () => {
  const fake = deps(null, []);
  const call = covered(() => OK);

  expect(await runWithCaptcha(call, fake)).toEqual(OK);
  expect(call).toHaveBeenCalledWith(undefined);
  expect(fake.solve).not.toHaveBeenCalled();
  expect(fake.refreshSiteKey).not.toHaveBeenCalled();
});

test('with a site key it solves the check for that key, then calls with its token', async () => {
  const fake = deps(KEY, ['token-1']);
  const call = covered(() => OK);

  expect(await runWithCaptcha(call, fake)).toEqual(OK);
  expect(fake.solve).toHaveBeenCalledWith(KEY);
  expect(call).toHaveBeenCalledTimes(1);
  expect(call).toHaveBeenCalledWith('token-1');
});

test('a check that finds the key gone (the owner turned it off) goes ahead without a token', async () => {
  const fake = deps(KEY, []);
  fake.solve.mockImplementation(() => Promise.resolve(undefined));
  const call = covered(() => OK);

  expect(await runWithCaptcha(call, fake)).toEqual(OK);
  expect(call).toHaveBeenCalledTimes(1);
  expect(call).toHaveBeenCalledWith(undefined);
});

test('a cancelled check never calls Auth and answers cancelled', async () => {
  const fake = deps(KEY, [null]);
  const call = covered(() => OK);

  expect(await runWithCaptcha(call, fake)).toBe(CAPTCHA_CANCELLED);
  expect(CAPTCHA_CANCELLED).toEqual({ ok: false, error: 'auth.error.cancelled' });
  expect(call).not.toHaveBeenCalled();
});

test('a refusal with no key known re-reads the config once, shows the check and retries once with its token', async () => {
  const fake = deps(null, ['token-1'], KEY);
  const call = covered((token) => (token === undefined ? REFUSED : OK));

  expect(await runWithCaptcha(call, fake)).toEqual(OK);
  expect(fake.refreshSiteKey).toHaveBeenCalledTimes(1);
  expect(fake.solve).toHaveBeenCalledWith(KEY);
  expect(call.mock.calls).toEqual([[undefined], ['token-1']]);
});

test('a refusal when the re-read still has no key answers the refusal without a check', async () => {
  const fake = deps(null, [], null);
  const call = covered(() => REFUSED);

  expect(await runWithCaptcha(call, fake)).toEqual(REFUSED);
  expect(fake.solve).not.toHaveBeenCalled();
  expect(call).toHaveBeenCalledTimes(1);
});

test('a second refusal is answered, never looped: two calls and one re-read at most', async () => {
  const fake = deps(KEY, ['token-1', 'token-2', 'token-3']);
  const call = covered(() => REFUSED);

  expect(await runWithCaptcha(call, fake)).toEqual(REFUSED);
  expect(call.mock.calls).toEqual([['token-1'], ['token-2']]);
  expect(fake.refreshSiteKey).toHaveBeenCalledTimes(1);
});

test('cancelling the retry check answers cancelled, not the refusal', async () => {
  const fake = deps(KEY, ['token-1', null]);
  const call = covered(() => REFUSED);

  expect(await runWithCaptcha(call, fake)).toBe(CAPTCHA_CANCELLED);
  expect(call).toHaveBeenCalledTimes(1);
});

test('each run solves its own token: a token is never reused', async () => {
  const fake = deps(KEY, ['token-1', 'token-2']);
  const call = covered(() => OK);

  await runWithCaptcha(call, fake);
  await runWithCaptcha(call, fake);
  expect(call.mock.calls).toEqual([['token-1'], ['token-2']]);
});

test('any other failure is answered as is, with no re-read', async () => {
  const fake = deps(KEY, ['token-1']);
  const wrong: Outcome = { ok: false, error: 'auth.error.invalidCredentials' };

  expect(await runWithCaptcha(() => Promise.resolve(wrong), fake)).toEqual(wrong);
  expect(fake.refreshSiteKey).not.toHaveBeenCalled();
});

test("a call's own success fields come back untouched", async () => {
  const signUp = { ok: true as const, needsConfirmation: true };
  expect(await runWithCaptcha(() => Promise.resolve(signUp), deps(null, []))).toBe(signUp);
});
