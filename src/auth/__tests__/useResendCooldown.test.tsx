import { act, renderHook } from '@testing-library/react-native';

import { RESEND_COOLDOWN_SECONDS, useResendCooldown } from '../useResendCooldown';

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

async function advance(ms: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  });
}

test("a code just sent waits out Auth's 60 s window, counting whole seconds down to zero", async () => {
  expect(RESEND_COOLDOWN_SECONDS).toBe(60);
  const { result } = await renderHook(() => useResendCooldown(true));
  expect(result.current.secondsLeft).toBe(60);
  await advance(1000);
  expect(result.current.secondsLeft).toBe(59);
  await advance(58_500);
  expect(result.current.secondsLeft).toBe(1);
  await advance(500);
  expect(result.current.secondsLeft).toBe(0);
  await advance(5000);
  expect(result.current.secondsLeft).toBe(0);
});

test('with no code just sent it starts at zero, and restart waits again', async () => {
  const { result } = await renderHook(() => useResendCooldown(false));
  expect(result.current.secondsLeft).toBe(0);
  await act(async () => {
    result.current.restart();
    await Promise.resolve();
  });
  expect(result.current.secondsLeft).toBe(60);
  await advance(30_000);
  expect(result.current.secondsLeft).toBe(30);
});

// The user leaves for the mail app, where JavaScript timers may pause: the count follows the clock.
test('time away counts: after a 2-minute pause of the timers it reads zero at the next tick', async () => {
  const { result } = await renderHook(() => useResendCooldown(true));
  await act(async () => {
    jest.setSystemTime(Date.now() + 120_000);
    jest.advanceTimersByTime(1000);
    await Promise.resolve();
  });
  expect(result.current.secondsLeft).toBe(0);
});

test('its timer is cleared once the screen is gone', async () => {
  const clear = jest.spyOn(globalThis, 'clearInterval');
  const { unmount } = await renderHook(() => useResendCooldown(true));
  clear.mockClear();
  await unmount();
  expect(clear).toHaveBeenCalled();
  clear.mockRestore();
});
