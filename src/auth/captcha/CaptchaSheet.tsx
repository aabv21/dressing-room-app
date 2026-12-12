// The sign-in check: Turnstile's widget from `web/captcha.html` in a locked-down WebView, inside the app's
// bottom sheet (docs/app.md#the-sign-in-check-srcauthcaptcha, docs/red-team.md#sign-up-and-sign-in-captcha).
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { useI18n } from '../../i18n';
import { announceForAccessibility } from '../../ui/a11y';
import { BottomSheet } from '../../ui/BottomSheet';
import { SheetChoice } from '../../ui/SheetChoice';
import { fontSizes, spacing } from '../../ui/theme';
import { makeStyles, schemeOf, useTheme } from '../../ui/useTheme';
import { captchaPageUrl, isAllowedNavigation, parseCaptchaMessage } from './captchaPage';

/** From each (re)load to a token: long enough for an interactive challenge, short enough not to look hung. */
export const CAPTCHA_TIMEOUT_MS = 30_000;

/** Turnstile's widget is 65 px tall; the page pads it by 8 px. */
const FRAME_HEIGHT = 84;

/** `load`: the page or Turnstile never arrived (the network); `widget`: Turnstile refused (the key or hostname). */
type Failure = 'load' | 'widget';

const failureCopy = (failure: Failure) => (failure === 'load' ? 'auth.captcha.failed' : 'auth.captcha.failedStart');

export function CaptchaSheet({
  siteKey,
  onToken,
  onCancel,
  onRetry,
  timeoutMs = CAPTCHA_TIMEOUT_MS,
}: {
  siteKey: string;
  onToken: (token: string) => void;
  onCancel: () => void;
  /** Try again: the owner reads the config again and mounts a new sheet (or goes ahead without one). */
  onRetry: () => Promise<void>;
  timeoutMs?: number;
}): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { t } = useI18n();
  const scheme = schemeOf(useColorScheme());
  const [failure, setFailure] = useState<Failure | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [loading, setLoading] = useState(true);
  const delivered = useRef(false);

  useEffect(() => {
    if (failure !== null) return undefined;
    const timer = setTimeout(() => {
      fail('load');
    }, timeoutMs);
    return () => {
      clearTimeout(timer);
    };
  }, [failure, timeoutMs]);

  const failureText = failure === null ? null : t(failureCopy(failure));
  useEffect(() => {
    if (failureText !== null) announceForAccessibility(failureText);
  }, [failureText]);

  function fail(kind: Failure): void {
    setFailure((current) => current ?? kind);
  }

  const failToLoad = (): void => {
    fail('load');
  };

  function handleMessage(event: WebViewMessageEvent): void {
    const message = parseCaptchaMessage(event.nativeEvent.url, event.nativeEvent.data);
    if (message?.type === 'error') fail(message.reason);
    if (message?.type !== 'token' || delivered.current) return;
    delivered.current = true;
    onToken(message.token);
  }

  function retry(): void {
    if (retrying) return;
    setRetrying(true);
    void onRetry();
  }

  return (
    <BottomSheet visible title={t('auth.captcha.title')} subtitle={t('auth.captcha.subtitle')} onClose={onCancel} testID="captcha">
      {failure !== null ? (
        <Text style={styles.failed} accessibilityRole="alert">
          {failureText}
        </Text>
      ) : (
        <View style={styles.frame}>
          {/* No injected script and no file access; `*` sends every navigation to the allowlist instead of the OS. */}
          <WebView
            source={{ uri: captchaPageUrl(siteKey, scheme) }}
            style={styles.webView}
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={({ url }) => isAllowedNavigation(url)}
            onMessage={handleMessage}
            onError={failToLoad}
            onHttpError={failToLoad}
            onRenderProcessGone={failToLoad}
            onContentProcessDidTerminate={failToLoad}
            onLoadEnd={() => {
              setLoading(false);
            }}
            setSupportMultipleWindows={false}
            javaScriptCanOpenWindowsAutomatically={false}
            domStorageEnabled
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            mixedContentMode="never"
          />
          {loading ? (
            <ActivityIndicator style={StyleSheet.absoluteFill} color={c.muted} accessibilityLabel={t('auth.captcha.loading')} />
          ) : null}
        </View>
      )}
      {failure !== null ? <SheetChoice label={t('auth.captcha.retry')} tone="commit" disabled={retrying} onPress={retry} /> : null}
      <SheetChoice label={t('auth.captcha.cancel')} tone="quiet" onPress={onCancel} />
    </BottomSheet>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    frame: {
      height: FRAME_HEIGHT,
    },
    webView: {
      flex: 1,
      backgroundColor: c.surface,
    },
    failed: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
      paddingVertical: spacing.sm,
    },
  }),
);
