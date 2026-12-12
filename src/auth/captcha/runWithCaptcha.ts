// One captcha-covered Auth call: a fresh token first while a site key is set, and one re-read and retry
// when Auth refuses for want of one, never more (docs/app.md#the-sign-in-check-srcauthcaptcha).
import type { AuthErrorKey } from '../errors';

export type CaptchaDeps = {
  /** The key this screen already read, null while none is set (or the read failed). */
  siteKey: () => Promise<string | null>;
  /** A new read, for when Auth says a token is needed after all. */
  refreshSiteKey: () => Promise<string | null>;
  /** Shows the check: a new token per call, null when the user closes it, undefined when the key is gone. */
  solve: (siteKey: string) => Promise<string | null | undefined>;
};

type Failure = { ok: false; error: AuthErrorKey };

/** A closed check: screens show nothing for it, as for a cancelled Apple or Google sheet. */
export const CAPTCHA_CANCELLED = { ok: false, error: 'auth.error.cancelled' } as const satisfies Failure;

const isRefusal = (result: { ok: true } | Failure): boolean => !result.ok && result.error === 'auth.error.captcha';

export async function runWithCaptcha<R extends { ok: true } | Failure>(
  call: (captchaToken: string | undefined) => Promise<R>,
  deps: CaptchaDeps,
): Promise<R | typeof CAPTCHA_CANCELLED> {
  const siteKey = await deps.siteKey();
  const solved = siteKey === null ? undefined : await deps.solve(siteKey);
  if (solved === null) return CAPTCHA_CANCELLED;

  const result = await call(solved);
  if (!isRefusal(result)) return result;

  const fresh = await deps.refreshSiteKey();
  if (fresh === null) return result;
  const retry = await deps.solve(fresh);
  return retry === null ? CAPTCHA_CANCELLED : call(retry);
}
