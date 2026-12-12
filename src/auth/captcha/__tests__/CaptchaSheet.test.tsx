// The check's sheet: the hosted page in a locked-down WebView (mocked as a View carrying its props), a
// token only from that page, a retryable message instead of a hang, and Cancel back to the form.
jest.mock('react-native-reanimated', () => jest.requireActual<typeof import('../../../test/reanimatedMock')>('../../../test/reanimatedMock'));

import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { I18nProvider } from '../../../i18n/I18nProvider';
import { CAPTCHA_TIMEOUT_MS, CaptchaSheet } from '../CaptchaSheet';

const KEY = '1x00000000000000000000AA';
const PAGE = 'https://aabv21.github.io/dressing-room-app/captcha.html';
const FROM_PAGE = `${PAGE}?sitekey=${KEY}&theme=light`;
const TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

type Props = Record<string, unknown> & {
  source: { uri: string };
  onShouldStartLoadWithRequest: (request: { url: string }) => boolean;
};

async function open(timeoutMs?: number) {
  const onToken = jest.fn();
  const onCancel = jest.fn();
  await render(
    <I18nProvider>
      <CaptchaSheet siteKey={KEY} onToken={onToken} onCancel={onCancel} {...(timeoutMs === undefined ? {} : { timeoutMs })} />
    </I18nProvider>,
  );
  return { onToken, onCancel };
}

const webView = () => screen.getByTestId('webview');
const props = (): Props => webView().props as Props;
const message = (url: string, data: string) => ({ nativeEvent: { url, data } });

afterEach(() => {
  jest.useRealTimers();
});

test('loads the hosted page with the site key and the theme, under the sheet title', async () => {
  await open();
  expect(screen.getByText('One quick check')).toBeOnTheScreen();
  expect(screen.getByText('This keeps bots out of Dressing Room.')).toBeOnTheScreen();
  expect(props().source).toEqual({ uri: FROM_PAGE });
});

test('the WebView is locked down: no injected script, nothing handed to the OS, no extra windows or files', async () => {
  await open();
  const p = props();
  expect(p.originWhitelist).toEqual(['*']);
  expect(p.setSupportMultipleWindows).toBe(false);
  expect(p.javaScriptCanOpenWindowsAutomatically).toBe(false);
  expect(p.allowFileAccess).toBe(false);
  expect(p.allowFileAccessFromFileURLs).toBe(false);
  expect(p.allowUniversalAccessFromFileURLs).toBe(false);
  expect(p.mixedContentMode).toBe('never');
  expect(p.domStorageEnabled).toBe(true);
  for (const key of ['injectedJavaScript', 'injectedJavaScriptBeforeContentLoaded', 'injectedJavaScriptObject']) {
    expect(p).not.toHaveProperty(key);
  }
});

test('only the page and Cloudflare challenges may load; anything else is blocked', async () => {
  await open();
  expect(props().onShouldStartLoadWithRequest({ url: FROM_PAGE })).toBe(true);
  expect(props().onShouldStartLoadWithRequest({ url: 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/x' })).toBe(true);
  expect(props().onShouldStartLoadWithRequest({ url: 'https://www.cloudflare.com/privacypolicy/' })).toBe(false);
  expect(props().onShouldStartLoadWithRequest({ url: 'intent://scan/#Intent;end' })).toBe(false);
});

test("the page's token is handed over once", async () => {
  const { onToken } = await open();
  await fireEvent(webView(), 'message', message(FROM_PAGE, JSON.stringify({ type: 'token', token: TOKEN })));
  await fireEvent(webView(), 'message', message(FROM_PAGE, JSON.stringify({ type: 'token', token: 'YYYY.SECOND.TOKEN.YYYY' })));
  expect(onToken).toHaveBeenCalledTimes(1);
  expect(onToken).toHaveBeenCalledWith(TOKEN);
});

test('a message from anywhere else, or one of the wrong shape, is ignored', async () => {
  const { onToken } = await open();
  await fireEvent(webView(), 'message', message('https://challenges.cloudflare.com', TOKEN));
  await fireEvent(webView(), 'message', message('https://evil.example/captcha.html', TOKEN));
  await fireEvent(webView(), 'message', message(FROM_PAGE, '{"type":"token","token":"<b>"}'));
  await fireEvent(webView(), 'message', message(FROM_PAGE, JSON.stringify({ type: 'expired' })));
  expect(onToken).not.toHaveBeenCalled();
  expect(screen.queryByText(/didn't load/)).toBeNull();
});

test.each([
  ['the page failing to load (offline)', 'error', { nativeEvent: { code: -2, description: 'net::ERR_INTERNET_DISCONNECTED' } }],
  ['the page answering 404 (not published yet)', 'httpError', { nativeEvent: { statusCode: 404, description: 'Not Found' } }],
  ['the page reporting an error', 'message', message(FROM_PAGE, JSON.stringify({ type: 'error' }))],
  ["the WebView's renderer crashing", 'renderProcessGone', { nativeEvent: { didCrash: true } }],
])('%s shows a retryable message, and Try again loads the page afresh', async (_name, event, payload) => {
  await open();
  await fireEvent(webView(), event, payload);
  expect(screen.getByText("The check didn't load. Check your internet and try again.")).toBeOnTheScreen();
  expect(screen.queryByTestId('webview')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.queryByText(/didn't load/)).toBeNull();
  expect(props().source).toEqual({ uri: FROM_PAGE });
});

test('no token within the timeout shows the retryable message instead of hanging', async () => {
  jest.useFakeTimers();
  await open(1_000);
  expect(CAPTCHA_TIMEOUT_MS).toBe(30_000);
  await act(() => {
    jest.advanceTimersByTime(999);
  });
  expect(screen.queryByText(/didn't load/)).toBeNull();
  await act(() => {
    jest.advanceTimersByTime(1);
  });
  expect(screen.getByText("The check didn't load. Check your internet and try again.")).toBeOnTheScreen();
});

test('Cancel and the back button both cancel', async () => {
  const { onCancel, onToken } = await open();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalledTimes(1);
  await fireEvent(screen.getByTestId('captcha-modal'), 'requestClose');
  expect(onCancel).toHaveBeenCalledTimes(2);
  expect(onToken).not.toHaveBeenCalled();
});
