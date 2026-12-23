// How long until "Send a new code" may ask Auth again: its per-address window (hosted `max_frequency`,
// 60 s by default) would refuse sooner. Read from the clock, since timers can pause in the background.
import { useCallback, useEffect, useState } from 'react';

export const RESEND_COOLDOWN_SECONDS = 60;

const TICK_MS = 1000;

function secondsUntil(until: number | null, now: number): number {
  return until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000));
}

/** `runningAtStart`: a code went out just before the screen opened. `restart` after each new one. */
export function useResendCooldown(runningAtStart: boolean): { secondsLeft: number; restart: () => void } {
  const [until, setUntil] = useState<number | null>(() => (runningAtStart ? Date.now() + RESEND_COOLDOWN_SECONDS * 1000 : null));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (until === null) return undefined;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= until) clearInterval(timer);
    }, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [until]);

  const restart = useCallback(() => {
    const current = Date.now();
    setNow(current);
    setUntil(current + RESEND_COOLDOWN_SECONDS * 1000);
  }, []);

  return { secondsLeft: secondsUntil(until, now), restart };
}
