// "Change email" from Profile: the new address, then a 6-digit code from either email until Auth has
// changed it; a change already waiting opens on the code (docs/app.md#sign-in-and-security-srcauth).
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';

import { changeEmail, confirmEmailChange, fetchEmailChangeEnabled, loadSecurityState } from '../auth/accountSecurity';
import { useAuth } from '../auth/AuthProvider';
import type { AuthErrorKey } from '../auth/errors';
import { isValidEmail } from '../auth/validation';
import { type MessageKey, useI18n } from '../i18n';
import { announceForAccessibility } from '../ui/a11y';
import { BackChevron } from '../ui/BackChevron';
import { LinkText } from '../ui/LinkText';
import { Screen } from '../ui/Screen';
import { TextField } from '../ui/TextField';
import { colors, fontSizes, spacing } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';

const CODE_LENGTH = 6;

type Step =
  | { kind: 'loading' }
  | { kind: 'off' }
  | { kind: 'email' }
  | { kind: 'code'; next: string }
  | { kind: 'done'; email: string };

function leave(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/profile');
}

export default function ChangeEmailScreen(): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const { email: signedInEmail } = useAuth();
  const [current, setCurrent] = useState(signedInEmail ?? '');
  const [step, setStep] = useState<Step>({ kind: 'loading' });
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [note, setNote] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  // A change asked for earlier (here or on another phone) picks up at its code. Reached while the
  // server keeps email changes off (a link), the screen changes nothing.
  useEffect(() => {
    let mounted = true;
    void Promise.all([loadSecurityState().catch(() => null), fetchEmailChangeEnabled()]).then(([state, enabled]) => {
      if (!mounted) return;
      if (!enabled) {
        setStep({ kind: 'off' });
        return;
      }
      if (state !== null && state.email !== null) setCurrent(state.email);
      const pending = state?.pendingEmail ?? null;
      setStep(pending === null ? { kind: 'email' } : { kind: 'code', next: pending });
    });
    return () => {
      mounted = false;
    };
  }, []);

  function fail(key: AuthErrorKey | 'auth.error.emailRequired' | 'auth.error.invalidCodeFormat'): void {
    const message = t(key);
    setError(message);
    announceForAccessibility(message);
  }

  function reset(): void {
    setError(undefined);
    setNote(null);
  }

  async function ask(next: string, resend: boolean): Promise<void> {
    if (busy) return;
    reset();
    if (next === '') {
      fail('auth.error.emailRequired');
      return;
    }
    if (!isValidEmail(next)) {
      fail('auth.error.emailInvalid');
      return;
    }
    if (next.toLowerCase() === current.toLowerCase()) {
      fail('auth.error.sameEmail');
      return;
    }
    setBusy(true);
    try {
      const result = await changeEmail(next);
      if (!result.ok) {
        fail(result.error);
        return;
      }
      if (!result.pending) {
        setStep({ kind: 'done', email: next });
        return;
      }
      setCode('');
      setStep({ kind: 'code', next });
      if (resend) {
        setNote('security.email.codesSent');
        announceForAccessibility(t('security.email.codesSent'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function confirm(next: string): Promise<void> {
    if (busy) return;
    reset();
    if (code.length !== CODE_LENGTH || !/^\d+$/.test(code)) {
      fail('auth.error.invalidCodeFormat');
      return;
    }
    setBusy(true);
    try {
      const result = await confirmEmailChange(code, { next, current });
      if (!result.ok) {
        fail(result.error);
        return;
      }
      if (result.done) {
        setStep({ kind: 'done', email: next });
        announceForAccessibility(t('security.email.done', { email: next }));
        return;
      }
      setCode('');
      setNote('security.email.partial');
      announceForAccessibility(t('security.email.partial'));
    } finally {
      setBusy(false);
    }
  }

  const back = <BackChevron label={t('security.back')} onPress={leave} />;
  const title = t('security.email.title');

  if (step.kind === 'loading') {
    return (
      <Screen title={title} chrome="none" headerAccessory={back}>
        <ActivityIndicator color={colors.accent} accessibilityLabel={t('security.email.loading')} />
      </Screen>
    );
  }

  if (step.kind === 'off') {
    return (
      <Screen title={title} chrome="none" headerAccessory={back} cta={{ primary: { label: t('security.done'), tone: 'commit', onPress: leave } }}>
        <Text style={styles.message}>{t('security.email.off')}</Text>
      </Screen>
    );
  }

  if (step.kind === 'done') {
    return (
      <Screen title={title} chrome="none" headerAccessory={back} cta={{ primary: { label: t('security.done'), tone: 'commit', onPress: leave } }}>
        <Text style={styles.message} accessibilityLiveRegion="polite">
          {t('security.email.done', { email: step.email })}
        </Text>
      </Screen>
    );
  }

  const next = step.kind === 'code' ? step.next : null;
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        title={title}
        chrome="none"
        headerAccessory={back}
        cta={{
          primary:
            next === null
              ? {
                  label: t('security.email.submit'),
                  tone: 'commit',
                  disabled: busy,
                  onPress: () => {
                    void ask(address.trim(), false);
                  },
                }
              : {
                  label: t('security.email.confirm'),
                  tone: 'commit',
                  disabled: busy,
                  onPress: () => {
                    void confirm(next);
                  },
                },
        }}
      >
        {next === null ? (
          <>
            <Text style={styles.subtitle}>{t('security.email.current', { email: current })}</Text>
            <Text style={styles.subtitle}>{t('security.email.intro')}</Text>
            <TextField
              label={t('security.email.field')}
              placeholder={t('auth.field.emailPlaceholder')}
              value={address}
              onChangeText={setAddress}
              keyboardType="email-address"
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="done"
              onSubmitEditing={() => {
                void ask(address.trim(), false);
              }}
              error={error}
            />
          </>
        ) : (
          <>
            <Text style={styles.subtitle}>{t('security.email.codeIntro', { next, current })}</Text>
            <TextField
              label={t('auth.field.code')}
              placeholder={t('auth.field.codePlaceholder')}
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={CODE_LENGTH}
              returnKeyType="done"
              onSubmitEditing={() => {
                void confirm(next);
              }}
              error={error}
            />
            {note === null ? null : (
              <Text style={styles.note} accessibilityLiveRegion="polite">
                {t(note)}
              </Text>
            )}
            <View style={styles.links}>
              <LinkText
                role="button"
                style={styles.link}
                onPress={() => {
                  void ask(next, true);
                }}
              >
                {t('security.email.resend')}
              </LinkText>
              <LinkText
                role="button"
                style={styles.link}
                onPress={() => {
                  reset();
                  setAddress('');
                  setStep({ kind: 'email' });
                }}
              >
                {t('security.email.other')}
              </LinkText>
            </View>
          </>
        )}
      </Screen>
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
    message: {
      color: c.ink,
      fontSize: fontSizes.title,
      fontWeight: '600',
      lineHeight: 22,
    },
    note: {
      color: c.accent,
      fontSize: fontSizes.bodySmall,
      fontWeight: '600',
    },
    links: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      columnGap: spacing.md,
    },
    link: {
      color: c.accent,
      fontWeight: '700',
      fontSize: fontSizes.bodySmall,
    },
  }),
);
