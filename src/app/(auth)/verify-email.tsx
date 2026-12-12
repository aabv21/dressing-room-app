// The 6-digit code that confirms a new email account, after sign-up or a sign-in Auth refused until
// then; only what this phone handed over opens it (docs/app.md#the-sign-up-code).
import type { Session } from '@supabase/supabase-js';
import { Redirect, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';

import {
  claimSignUpPassword,
  type Client,
  newSignUpVerifier,
  resendSignUpCode,
  startSession,
  verifySignUpCode,
} from '../../auth/authService';
import { useCaptcha } from '../../auth/captcha/useCaptcha';
import { CodeField } from '../../auth/CodeField';
import type { AuthErrorKey } from '../../auth/errors';
import { clearCodeScreenHandoff, readCodeScreenHandoff } from '../../auth/signUpHandoff';
import { useResendCooldown } from '../../auth/useResendCooldown';
import { isCodeFormat } from '../../auth/validation';
import { useI18n } from '../../i18n';
import { announceForAccessibility } from '../../ui/a11y';
import { BackChevron } from '../../ui/BackChevron';
import { LinkText } from '../../ui/LinkText';
import { Screen } from '../../ui/Screen';
import { fontSizes, spacing } from '../../ui/theme';
import { makeStyles } from '../../ui/useTheme';

/** After a right code: the session, not yet the app's, and whether the account's password is settled. */
type Verified = { session: Session; passwordSettled: boolean };

export default function VerifyEmailScreen(): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const [handoff] = useState(readCodeScreenHandoff);
  const afterSignUp = handoff?.from === 'signup';
  const cooldown = useResendCooldown(afterSignUp);
  const captcha = useCaptcha();
  const verifier = useRef<Client | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [verified, setVerified] = useState<Verified | null>(null);

  // The password stays in this screen's state only.
  useEffect(() => {
    clearCodeScreenHandoff();
  }, []);

  if (handoff === null) return <Redirect href="/welcome" />;
  const { email } = handoff;

  function fail(key: AuthErrorKey | 'auth.error.invalidCodeFormat' | 'auth.verify.passwordFailed'): void {
    const message = t(key);
    setError(message);
    announceForAccessibility(message);
  }

  /** Settles the password (unless skipped), then hands the session over; `AuthProvider` and the guard take it from there. */
  async function finish(current: Verified, skipPassword: boolean): Promise<void> {
    const client = verifier.current;
    if (!current.passwordSettled && !skipPassword && handoff?.from === 'signup' && client !== null) {
      const claimed = await claimSignUpPassword(handoff.password, client);
      if (!claimed.ok) {
        fail('auth.verify.passwordFailed');
        return;
      }
      setVerified({ ...current, passwordSettled: true });
    }
    const started = await startSession(current.session);
    if (!started.ok) fail(started.error);
  }

  async function run(step: () => Promise<void>): Promise<void> {
    if (busy) return;
    setError(undefined);
    setSent(false);
    setBusy(true);
    try {
      await step();
    } finally {
      setBusy(false);
    }
  }

  async function confirm(): Promise<void> {
    if (!isCodeFormat(code)) {
      fail('auth.error.invalidCodeFormat');
      return;
    }
    verifier.current ??= newSignUpVerifier();
    const result = await verifySignUpCode(email, code, verifier.current);
    if (!result.ok) {
      fail(result.error);
      return;
    }
    // A sign-in's password is already the account's: Auth answered `email_not_confirmed` only after it.
    const current = { session: result.session, passwordSettled: !afterSignUp };
    setVerified(current);
    await finish(current, false);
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

  const cta =
    verified === null
      ? {
          primary: {
            label: t('auth.verify.cta'),
            tone: 'commit' as const,
            disabled: busy,
            onPress: () => {
              void run(confirm);
            },
          },
        }
      : {
          primary: {
            label: t('auth.verify.tryAgain'),
            tone: 'commit' as const,
            disabled: busy,
            onPress: () => {
              void run(() => finish(verified, false));
            },
          },
          ...(verified.passwordSettled
            ? {}
            : {
                secondary: {
                  label: t('auth.verify.continue'),
                  tone: 'ghost' as const,
                  disabled: busy,
                  onPress: () => {
                    void run(() => finish(verified, true));
                  },
                },
              }),
        };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen title={t('auth.verify.title')} chrome="none" headerAccessory={back} ctaAboveKeyboard cta={cta}>
        {verified === null ? (
          <>
            <Text style={styles.subtitle}>
              {afterSignUp ? t('auth.verify.sentIntro', { email }) : t('auth.verify.signInIntro', { email })}
            </Text>
            <CodeField
              showLabel={false}
              value={code}
              onChangeText={setCode}
              returnKeyType="done"
              onSubmitEditing={() => {
                void run(confirm);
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
          </>
        ) : error === undefined ? null : (
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        )}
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
    error: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
      fontWeight: '600',
      lineHeight: 18,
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
