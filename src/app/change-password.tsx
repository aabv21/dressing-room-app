// "Change password" from Profile: the new password twice, then a 6-digit code only when Auth asks to
// confirm it's you (docs/app.md#sign-in-and-security-srcauth).
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import type { TextInputInstance } from 'react-native';
import { KeyboardAvoidingView, Platform, StyleSheet, Text } from 'react-native';

import { changePassword, sendReauthCode } from '../auth/accountSecurity';
import { useAuth } from '../auth/AuthProvider';
import type { AuthErrorKey } from '../auth/errors';
import { newPasswordProblem } from '../auth/validation';
import { useI18n } from '../i18n';
import { announceForAccessibility } from '../ui/a11y';
import { BackChevron } from '../ui/BackChevron';
import { LinkText } from '../ui/LinkText';
import { Screen } from '../ui/Screen';
import { TextField } from '../ui/TextField';
import { fontSizes } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';

const CODE_LENGTH = 6;

type Step = 'password' | 'code' | 'done';

const PASSWORD_ERRORS: ReadonlySet<AuthErrorKey> = new Set(['auth.error.weakPassword', 'auth.error.samePassword']);

function leave(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/profile');
}

export default function ChangePasswordScreen(): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const { email } = useAuth();
  const [step, setStep] = useState<Step>('password');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const confirmRef = useRef<TextInputInstance>(null);

  function fail(key: AuthErrorKey | 'auth.error.invalidCodeFormat' | 'auth.error.passwordMismatch'): void {
    const message = t(key);
    setError(message);
    announceForAccessibility(message);
  }

  /** `nonce` is the reauthentication code; a first try sends none. */
  async function submit(nonce: string | null): Promise<void> {
    if (busy) return;
    setError(undefined);
    setCodeSent(false);
    const problem = newPasswordProblem(password, confirm);
    if (problem !== null) {
      fail(problem);
      return;
    }
    if (nonce !== null && (nonce.length !== CODE_LENGTH || !/^\d+$/.test(nonce))) {
      fail('auth.error.invalidCodeFormat');
      return;
    }
    setBusy(true);
    try {
      const result = await changePassword(password, nonce);
      if (result.ok) {
        setStep('done');
        announceForAccessibility(t('security.password.done'));
        return;
      }
      if (result.error !== 'needsCode') {
        // The server's refusal of the password itself sends the user back to type another.
        if (PASSWORD_ERRORS.has(result.error)) {
          setCode('');
          setStep('password');
        }
        fail(result.error);
        return;
      }
      const sent = await sendReauthCode();
      if (!sent.ok) {
        fail(sent.error);
        return;
      }
      setStep('code');
    } finally {
      setBusy(false);
    }
  }

  async function resend(): Promise<void> {
    setError(undefined);
    setCodeSent(false);
    const sent = await sendReauthCode();
    if (!sent.ok) {
      fail(sent.error);
      return;
    }
    setCodeSent(true);
    announceForAccessibility(t('auth.forgotPassword.codeSent'));
  }

  const back = <BackChevron label={t('security.back')} onPress={leave} />;

  if (step === 'done') {
    return (
      <Screen
        title={t('security.password.title')}
        chrome="none"
        headerAccessory={back}
        cta={{ primary: { label: t('security.done'), tone: 'commit', onPress: leave } }}
      >
        <Text style={styles.message} accessibilityLiveRegion="polite">
          {t('security.password.done')}
        </Text>
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        title={t('security.password.title')}
        chrome="none"
        headerAccessory={back}
        cta={{
          primary:
            step === 'password'
              ? {
                  label: t('security.changePassword'),
                  tone: 'commit',
                  disabled: busy,
                  onPress: () => {
                    void submit(null);
                  },
                }
              : {
                  label: t('security.password.confirm'),
                  tone: 'commit',
                  disabled: busy,
                  onPress: () => {
                    void submit(code);
                  },
                },
        }}
      >
        {step === 'password' ? (
          <>
            <Text style={styles.subtitle}>{t('security.password.intro')}</Text>
            <TextField
              label={t('auth.field.newPassword')}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="next"
              onSubmitEditing={() => {
                confirmRef.current?.focus();
              }}
              submitBehavior="submit"
            />
            <TextField
              ref={confirmRef}
              label={t('auth.field.confirmPassword')}
              value={confirm}
              onChangeText={setConfirm}
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="done"
              onSubmitEditing={() => {
                void submit(null);
              }}
              error={error}
            />
          </>
        ) : (
          <>
            <Text style={styles.subtitle}>{t('security.password.codeIntro', { email: email ?? '' })}</Text>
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
                void submit(code);
              }}
              error={error}
            />
            {codeSent ? (
              <Text style={styles.sent} accessibilityLiveRegion="polite">
                {t('auth.forgotPassword.codeSent')}
              </Text>
            ) : null}
            <LinkText
              role="button"
              style={styles.link}
              onPress={() => {
                void resend();
              }}
            >
              {t('security.password.resend')}
            </LinkText>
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
    link: {
      color: c.accent,
      fontWeight: '700',
      fontSize: fontSizes.bodySmall,
    },
    sent: {
      color: c.accent,
      fontSize: fontSizes.bodySmall,
      fontWeight: '600',
    },
  }),
);
