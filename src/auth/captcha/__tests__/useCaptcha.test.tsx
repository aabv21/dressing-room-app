// The hook a sign-in screen uses: it reads the config once per visit, shows the sheet only while a site key
// is set, hands each covered call a fresh token, and re-reads once when Auth asks for one.
jest.mock('react-native-reanimated', () => jest.requireActual<typeof import('../../../test/reanimatedMock')>('../../../test/reanimatedMock'));

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';

import type { AuthErrorKey } from '../../errors';
import { I18nProvider } from '../../../i18n/I18nProvider';
import type { PublicAppConfig } from '../../../lib/publicAppConfig';
import { CAPTCHA_CANCELLED } from '../runWithCaptcha';
import { useCaptcha, type Captcha } from '../useCaptcha';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

const KEY = '1x00000000000000000000AA';
const FROM_PAGE = `https://aabv21.github.io/dressing-room-app/captcha.html?sitekey=${KEY}&theme=light`;
const OFF: PublicAppConfig = { captchaSiteKey: null, appleWebSignIn: false, studioPhoto: false, tryOn: false, connector: false, household: false };
const ON: PublicAppConfig = { ...OFF, captchaSiteKey: KEY };

type Outcome = { ok: true } | { ok: false; error: AuthErrorKey };

let captcha: Captcha | null = null;

function Screen({ read }: { read: () => Promise<PublicAppConfig> }): React.JSX.Element | null {
  const current = useCaptcha(read);
  useEffect(() => {
    captcha = current;
  });
  return current.sheet;
}

async function mount(read: () => Promise<PublicAppConfig>) {
  const view = await render(
    <I18nProvider>
      <Screen read={read} />
    </I18nProvider>,
  );
  return view;
}

/** A covered Auth call that answers `answer(token)` and records the token. */
const covered = (answer: (token: string | undefined) => Outcome) =>
  jest.fn((token: string | undefined) => Promise.resolve(answer(token)));

const run = (call: (token: string | undefined) => Promise<Outcome>): Promise<Outcome> => {
  if (captcha === null) throw new Error('not mounted');
  return captcha.run(call);
};

async function postToken(token: string): Promise<void> {
  await fireEvent(await screen.findByTestId('webview'), 'message', { nativeEvent: { url: FROM_PAGE, data: JSON.stringify({ type: 'token', token }) } });
}

beforeEach(() => {
  captcha = null;
});

test('with no site key the call goes straight through with no token, and no sheet ever shows', async () => {
  const read = jest.fn(() => Promise.resolve(OFF));
  await mount(read);
  const call = covered(() => ({ ok: true }));

  await act(async () => {
    expect(await run(call)).toEqual({ ok: true });
  });
  expect(call).toHaveBeenCalledWith(undefined);
  expect(screen.queryByTestId('webview')).toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
});

test('with a site key the sheet shows, its token reaches the call, and the sheet closes', async () => {
  await mount(() => Promise.resolve(ON));
  const call = covered(() => ({ ok: true }));

  let outcome: Promise<Outcome> = Promise.resolve({ ok: true });
  await act(() => {
    outcome = run(call);
  });
  await postToken('XXXX.DUMMY.TOKEN.XXXX');
  expect(await outcome).toEqual({ ok: true });
  expect(call).toHaveBeenCalledWith('XXXX.DUMMY.TOKEN.XXXX');
  await waitFor(() => {
    expect(screen.queryByTestId('webview')).toBeNull();
  });
});

test('Cancel answers cancelled and never calls Auth', async () => {
  await mount(() => Promise.resolve(ON));
  const call = covered(() => ({ ok: true }));

  let outcome: Promise<Outcome> = Promise.resolve({ ok: true });
  await act(() => {
    outcome = run(call);
  });
  await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
  expect(await outcome).toBe(CAPTCHA_CANCELLED);
  expect(call).not.toHaveBeenCalled();
  expect(screen.queryByTestId('webview')).toBeNull();
});

test('a refusal with no key known re-reads the config once and shows the check', async () => {
  const read = jest.fn().mockResolvedValueOnce(OFF).mockResolvedValue(ON);
  await mount(read);
  const call = covered((token) => (token === undefined ? { ok: false, error: 'auth.error.captcha' } : { ok: true }));

  let outcome: Promise<Outcome> = Promise.resolve({ ok: true });
  await act(() => {
    outcome = run(call);
  });
  await postToken('XXXX.DUMMY.TOKEN.XXXX');
  expect(await outcome).toEqual({ ok: true });
  expect(read).toHaveBeenCalledTimes(2);
  expect(call.mock.calls).toEqual([[undefined], ['XXXX.DUMMY.TOKEN.XXXX']]);
});

test('leaving the screen while the check is open answers cancelled', async () => {
  const view = await mount(() => Promise.resolve(ON));
  const call = covered(() => ({ ok: true }));

  let outcome: Promise<Outcome> = Promise.resolve({ ok: true });
  await act(() => {
    outcome = run(call);
  });
  await screen.findByTestId('webview');
  await view.unmount();
  expect(await outcome).toBe(CAPTCHA_CANCELLED);
  expect(call).not.toHaveBeenCalled();
});
