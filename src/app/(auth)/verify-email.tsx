// The 6-digit code that confirms a new email account, after sign-up or a sign-in Auth refused until
// then; the session it returns moves the guard on (docs/app.md#the-sign-up-code).
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';

import { confirmSignUp, resendSignUpCode } from '../../auth/authService';
import { useCaptcha } from '../../auth/captcha/useCaptcha';
import { CodeField } from '../../auth/CodeField';
import type { AuthErrorKey } from '../../auth/errors';
import { useResendCooldown } from '../../auth/useResendCooldown';
import { isCodeFormat, isValidEmail } from '../../auth/validation';
import { useI18n } from '../../i18n';
import { announceForAccessibility } from '../../ui/a11y';
import { BackChevron } from '../../ui/BackChevron';
import { LinkText } from '../../ui/LinkText';
import { Screen } from '../../ui/Screen';
import { fontSizes, spacing } from '../../ui/theme';
import { makeStyles } from '../../ui/useTheme';

export default function VerifyEmailScreen(): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const params = useLocalSearchParams<{ email?: string; from?: string }>();
  const email = typeof params.email === 'string' ? params.email.trim() : '';
  // Anything but a sign-in means sign-up, whose copy never claims a code was sent.
  const afterSignUp = params.from !== 'signin';
  const cooldown = useResendCooldown(afterSignUp);
  const captcha = useCaptcha();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [sent, setSent] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);

  if (!isValidEmail(email)) return <Redirect href="/welcome" />;

  function fail(key: AuthErrorKey | 'auth.error.invalidCodeFormat'): void {
    const message = t(key);
    setError(message);
    announceForAccessibility(message);
  }

  async function confirm(): Promise<void> {
    if (verifying) return;
    setError(undefined);
    setSent(false);
    if (!isCodeFormat(code)) {
      fail('auth.error.invalidCodeFormat');
      return;
    }
    setVerifying(true);
    try {
      // On success `AuthProvider` sees the session and the guard opens onboarding.
      const result = await confirmSignUp(email, code);
      if (!result.ok) fail(result.error);
    } finally {
      setVerifying(false);
    }
  }

  async function resend(): Promise<void> {
    if (resending || cooldown.secondsLeft > 0) return;
    setError(undefined);
    setSent(false);
    setResending(true);
    try {
      const result = await captcha.run((token) => resendSignUpCode(email, undefined, token));
      if (!result.ok) {
        // A closed check is a dismissal, as on the other sign-in screens.
        if (result.error !== 'auth.error.cancelled') fail(result.error);
        return;
      }
      setSent(true);
      announceForAccessibility(t('auth.verify.codeSent'));
      cooldown.restart();
    } finally {
      setResending(false);
    }
  }

  const back = (
    <BackChevron
      label={t('auth.back')}
      onPress={() => {
        if (router.canGoBack()) router.back();
        else router.replace(afterSignUp ? '/welcome' : '/sign-in');
      }}
    />
  );

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        title={t('auth.verify.title')}
        chrome="none"
        headerAccessory={back}
        cta={{
          primary: {
            label: t('auth.verify.cta'),
            tone: 'commit',
            disabled: verifying,
            onPress: () => {
              void confirm();
            },
          },
        }}
      >
        <Text style={styles.subtitle}>
          {afterSignUp ? t('auth.verify.sentIntro', { email }) : t('auth.verify.signInIntro', { email })}
        </Text>
        <CodeField
          showLabel={false}
          value={code}
          onChangeText={setCode}
          returnKeyType="done"
          onSubmitEditing={() => {
            void confirm();
          }}
          error={error}
          testID="verify-email-code"
        />
        {sent ? (
          <Text style={styles.sent} accessibilityLiveRegion="polite">
            {t('auth.verify.codeSent')}
          </Text>
        ) : null}
        <Text style={styles.hint}>{t('auth.verify.spam')}</Text>
        <View style={styles.footerRow}>
          <LinkText
            role="button"
            style={styles.link}
            disabled={resending || cooldown.secondsLeft > 0}
            onPress={() => {
              void resend();
            }}
          >
            {cooldown.secondsLeft > 0 ? t('auth.verify.resendIn', { seconds: cooldown.secondsLeft }) : t('auth.verify.resend')}
          </LinkText>
          {afterSignUp ? (
            <LinkText
              style={styles.link}
              onPress={() => {
                router.replace('/sign-in');
              }}
            >
              {t('auth.verify.signInInstead')}
            </LinkText>
          ) : null}
        </View>
      </Screen>
      {captcha.sheet}
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    flex: {
      flex: 1,
    },
    subtitle: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
    },
    sent: {
      color: c.accent,
      fontSize: fontSizes.bodySmall,
      fontWeight: '600',
    },
    hint: {
      color: c.muted,
      fontSize: fontSizes.caption,
    },
    footerRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'center',
      columnGap: spacing.md,
    },
    link: {
      color: c.accent,
      fontWeight: '700',
      fontSize: fontSizes.bodySmall,
    },
  }),
);
