// The sign-in check: Turnstile's widget from `web/captcha.html` in a locked-down WebView, inside the app's
// bottom sheet (docs/app.md#the-sign-in-check-srcauthcaptcha, docs/red-team.md#sign-up-and-sign-in-captcha).
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { useI18n } from '../../i18n';
import { BottomSheet } from '../../ui/BottomSheet';
import { SheetChoice } from '../../ui/SheetChoice';
import { fontSizes, spacing } from '../../ui/theme';
import { makeStyles, schemeOf, useTheme } from '../../ui/useTheme';
import { captchaPageUrl, isAllowedNavigation, parseCaptchaMessage } from './captchaPage';

/** From each (re)load to a token: long enough for an interactive challenge, short enough not to look hung. */
export const CAPTCHA_TIMEOUT_MS = 30_000;

/** Turnstile's widget is 65 px tall; the page pads it by 8 px. */
const FRAME_HEIGHT = 84;

export function CaptchaSheet({
  siteKey,
  onToken,
  onCancel,
  timeoutMs = CAPTCHA_TIMEOUT_MS,
}: {
  siteKey: string;
  onToken: (token: string) => void;
  onCancel: () => void;
  timeoutMs?: number;
}): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { t } = useI18n();
  const scheme = schemeOf(useColorScheme());
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const delivered = useRef(false);

  useEffect(() => {
    if (failed) return undefined;
    const timer = setTimeout(() => {
      setFailed(true);
    }, timeoutMs);
    return () => {
      clearTimeout(timer);
    };
  }, [attempt, failed, timeoutMs]);

  function fail(): void {
    setFailed(true);
  }

  function handleMessage(event: WebViewMessageEvent): void {
    const message = parseCaptchaMessage(event.nativeEvent.url, event.nativeEvent.data);
    if (message?.type === 'error') fail();
    if (message?.type !== 'token' || delivered.current) return;
    delivered.current = true;
    onToken(message.token);
  }

  function retry(): void {
    setLoading(true);
    setFailed(false);
    setAttempt((previous) => previous + 1);
  }

  return (
    <BottomSheet visible title={t('auth.captcha.title')} subtitle={t('auth.captcha.subtitle')} onClose={onCancel} testID="captcha">
      {failed ? (
        <Text style={styles.failed} accessibilityRole="alert">
          {t('auth.captcha.failed')}
        </Text>
      ) : (
        <View style={styles.frame}>
          {/* No injected script and no file access; `*` sends every navigation to the allowlist instead of the OS. */}
          <WebView
            key={attempt}
            source={{ uri: captchaPageUrl(siteKey, scheme) }}
            style={styles.webView}
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={({ url }) => isAllowedNavigation(url)}
            onMessage={handleMessage}
            onError={fail}
            onHttpError={fail}
            onRenderProcessGone={fail}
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
      {failed ? <SheetChoice label={t('auth.captcha.retry')} tone="commit" onPress={retry} /> : null}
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
