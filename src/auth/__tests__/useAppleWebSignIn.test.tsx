import { renderHook, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

jest.mock('../../lib/publicAppConfig', () => jest.requireActual<typeof import('../../test/publicAppConfigMock')>('../../test/publicAppConfigMock'));

import type { PublicAppConfig } from '../../lib/publicAppConfig';
import { useAppleWebSignIn } from '../useAppleWebSignIn';

const ORIGINAL_OS = Platform.OS;
const config = (appleWebSignIn: boolean): PublicAppConfig => ({
  captchaSiteKey: null,
  appleWebSignIn,
  studioPhoto: false,
  tryOn: false,
  connector: false,
  household: false,
  polls: false,
});

afterEach(() => {
  Platform.OS = ORIGINAL_OS;
});

test('off Android it is false without reading the flags: iOS signs in with Apple natively', async () => {
  Platform.OS = 'ios';
  const read = jest.fn(() => Promise.resolve(config(true)));

  const { result } = await renderHook(() => useAppleWebSignIn(read));

  expect(result.current).toBe(false);
  expect(read).not.toHaveBeenCalled();
});

test('on Android it follows apple_web_sign_in, false until the one read answers', async () => {
  Platform.OS = 'android';
  const read = jest.fn(() => Promise.resolve(config(true)));

  const { result, rerender } = await renderHook(() => useAppleWebSignIn(read));

  await waitFor(() => {
    expect(result.current).toBe(true);
  });
  await rerender({});
  expect(read).toHaveBeenCalledTimes(1);
});

test('on Android a flag that is off keeps the button hidden', async () => {
  Platform.OS = 'android';

  const { result } = await renderHook(() => useAppleWebSignIn(() => Promise.resolve(config(false))));

  await waitFor(() => {
    expect(result.current).toBe(false);
  });
});

test('a read that fails means off, and an answer after unmount changes nothing', async () => {
  Platform.OS = 'android';
  const failed = await renderHook(() => useAppleWebSignIn(() => Promise.reject(new Error('offline'))));
  await waitFor(() => {
    expect(failed.result.current).toBe(false);
  });

  let answer: (value: PublicAppConfig) => void = () => undefined;
  const late = await renderHook(() =>
    useAppleWebSignIn(
      () =>
        new Promise<PublicAppConfig>((resolve) => {
          answer = resolve;
        }),
    ),
  );
  await late.unmount();
  answer(config(true));
  expect(late.result.current).toBe(false);
});
