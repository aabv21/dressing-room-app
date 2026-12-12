// What a sign-in screen uses: `run` wraps each captcha-covered Auth call, `sheet` goes anywhere in the
// screen (docs/app.md#the-sign-in-check-srcauthcaptcha).
import { useEffect, useRef, useState } from 'react';
import { Keyboard } from 'react-native';

import { fetchPublicAppConfig, type PublicAppConfig } from '../../lib/publicAppConfig';
import type { AuthErrorKey } from '../errors';
import { CaptchaSheet } from './CaptchaSheet';
import { CAPTCHA_CANCELLED, runWithCaptcha } from './runWithCaptcha';

export type Captcha = {
  run: <R extends { ok: true } | { ok: false; error: AuthErrorKey }>(
    call: (captchaToken: string | undefined) => Promise<R>,
  ) => Promise<R | typeof CAPTCHA_CANCELLED>;
  sheet: React.JSX.Element | null;
};

type Request = { id: number; siteKey: string };

/** Reads `public_app_config()` once per visit, like Profile reads its flags; a failed read means no check. */
export function useCaptcha(read: () => Promise<PublicAppConfig> = fetchPublicAppConfig): Captcha {
  const config = useRef<Promise<PublicAppConfig> | null>(null);
  const pending = useRef<((token: string | null | undefined) => void) | null>(null);
  const nextId = useRef(0);
  const [request, setRequest] = useState<Request | null>(null);

  useEffect(() => {
    config.current ??= read();
    return () => {
      pending.current?.(null);
      pending.current = null;
    };
  }, [read]);

  function finish(token: string | null | undefined): void {
    const resolve = pending.current;
    pending.current = null;
    setRequest(null);
    resolve?.(token);
  }

  function show(siteKey: string): void {
    nextId.current += 1;
    setRequest({ id: nextId.current, siteKey });
  }

  const siteKey = async (fresh: boolean): Promise<string | null> => {
    if (fresh || config.current === null) config.current = read();
    return (await config.current).captchaSiteKey;
  };

  /** Try again: a rotated, removed or misconfigured key recovers without leaving the screen. */
  async function retry(): Promise<void> {
    const key = await siteKey(true);
    if (pending.current === null) return;
    if (key === null) finish(undefined);
    else show(key);
  }

  const run: Captcha['run'] = (call) =>
    runWithCaptcha(call, {
      siteKey: () => siteKey(false),
      refreshSiteKey: () => siteKey(true),
      solve: (key) =>
        new Promise<string | null | undefined>((resolve) => {
          pending.current?.(null);
          pending.current = resolve;
          // A modal opened over the keyboard sits behind it on iOS: the anchored CTAs leave it up.
          Keyboard.dismiss();
          show(key);
        }),
    });

  const sheet =
    request === null ? null : (
      <CaptchaSheet
        key={request.id}
        siteKey={request.siteKey}
        onToken={finish}
        onCancel={() => {
          finish(null);
        }}
        onRetry={retry}
      />
    );

  return { run, sheet };
}
