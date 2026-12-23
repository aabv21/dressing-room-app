import { router } from 'expo-router';
import { useRef, useState } from 'react';
import type { TextInputInstance } from 'react-native';
import { KeyboardAvoidingView, Linking, Platform, StyleSheet, Text, View } from 'react-native';

import { takeAppleWebError } from '../../auth/appleWebHandoff';
import { signInWithApple, signInWithAppleWeb, signInWithGoogle, signUpWithEmail } from '../../auth/authService';
import { useCaptcha } from '../../auth/captcha/useCaptcha';
import { handOffToCodeScreen } from '../../auth/signUpHandoff';
import { useAppleWebSignIn } from '../../auth/useAppleWebSignIn';
import { isValidEmail, MIN_PASSWORD_LENGTH } from '../../auth/validation';
import { useI18n } from '../../i18n';
import { privacyPolicyUrl } from '../../lib/links';
import { announceForAccessibility } from '../../ui/a11y';
import { LanguageToggle } from '../../ui/LanguageToggle';
import { LinkText } from '../../ui/LinkText';
import { Screen } from '../../ui/Screen';
import { SocialButton } from '../../ui/SocialButton';
import { fontSizes, spacing } from '../../ui/theme';
import { makeStyles } from '../../ui/useTheme';
import { TextField } from '../../ui/TextField';


export default function WelcomeScreen() {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const [passwordError, setPasswordError] = useState<string | undefined>(undefined);
  // A sign-in the Apple redirect route finished on its own and Auth refused says so here (`auth/apple.tsx`).
  const [socialError, setSocialError] = useState<string | undefined>(() => {
    const handedOff = takeAppleWebError();
    return handedOff === null ? undefined : t(handedOff);
  });
  const [submitting, setSubmitting] = useState(false);
  const [socialSubmitting, setSocialSubmitting] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);
  const captcha = useCaptcha();
  // iOS always offers Apple natively, first; Android only through the browser tab, once the owner turns it on, and
  // below Google, so its late arrival (after the flag read) never moves Google under a finger.
  const appleOnAndroid = useAppleWebSignIn();

  function showFieldError(field: 'email' | 'password', message: string): void {
    (field === 'email' ? setEmailError : setPasswordError)(message);
    announceForAccessibility(message);
  }

  async function handleCreateAccount(): Promise<void> {
    setEmailError(undefined);
    setPasswordError(undefined);
    const trimmedEmail = email.trim();
    if (trimmedEmail === '') {
      showFieldError('email', t('auth.error.emailRequired'));
      return;
    }
    if (!isValidEmail(trimmedEmail)) {
      showFieldError('email', t('auth.error.emailInvalid'));
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      showFieldError('password', t('auth.error.weakPassword'));
      return;
    }
    setSubmitting(true);
    try {
      const result = await captcha.run((token) => signUpWithEmail(trimmedEmail, password, undefined, token));
      if (!result.ok) {
        // A closed check is a dismissal, like a cancelled Apple or Google sheet.
        if (result.error === 'auth.error.cancelled') return;
        showFieldError(result.error === 'auth.error.emailInUse' ? 'email' : 'password', t(result.error));
        return;
      }
      // With email confirmations off, `signUp` already returns a session and the root guard navigates.
      if (result.needsConfirmation) {
        // In memory, never in the route: the code screen makes this password the account's.
        handOffToCodeScreen({ email: trimmedEmail, from: 'signup', password });
        router.push('/verify-email');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApple(): Promise<void> {
    setSocialError(undefined);
    setSocialSubmitting(true);
    try {
      const result = await (Platform.OS === 'ios' ? signInWithApple() : signInWithAppleWeb());
      // A user cancel is an ordinary dismissal, not an error — show nothing.
      if (!result.ok && result.error !== 'auth.error.cancelled') {
        setSocialError(t(result.error));
        announceForAccessibility(t(result.error));
      }
    } finally {
      setSocialSubmitting(false);
    }
  }

  async function handleGoogle(): Promise<void> {
    setSocialError(undefined);
    setSocialSubmitting(true);
    try {
      const result = await signInWithGoogle();
      if (!result.ok && result.error !== 'auth.error.cancelled') {
        setSocialError(t(result.error));
        announceForAccessibility(t(result.error));
      }
    } finally {
      setSocialSubmitting(false);
    }
  }

  const appleButton = (
    <SocialButton
      provider="apple"
      disabled={socialSubmitting || submitting}
      onPress={() => {
        void handleApple();
      }}
    />
  );

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        title={t('auth.welcome.title')}
        titleVariant="hero"
        chrome="none"
        ctaAboveKeyboard
        headerAccessory={
          <View style={styles.languageRow} testID="welcome-language-row">
            <LanguageToggle />
          </View>
        }
        cta={{
          primary: {
            label: t('auth.welcome.cta'),
            tone: 'commit',
            onPress: () => {
              void handleCreateAccount();
            },
            // Disabled during a social sign-in too, not just its own email/password submit —
            // a tap here while Apple/Google is mid-flow would otherwise fire a second signUp.
            disabled: submitting || socialSubmitting,
          },
        }}
      >
        <Text style={styles.subtitle}>{t('auth.welcome.subtitle')}</Text>

        <View testID="welcome-social-section" style={styles.socialSection}>
          {Platform.OS === 'ios' ? appleButton : null}
          <SocialButton
            provider="google"
            disabled={socialSubmitting || submitting}
            onPress={() => {
              void handleGoogle();
            }}
          />
          {appleOnAndroid ? appleButton : null}
          {socialError !== undefined ? (
            <Text style={styles.socialError} accessibilityLiveRegion="polite">
              {socialError}
            </Text>
          ) : null}
        </View>

        <View style={styles.divider}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerLabel}>{t('auth.divider.email')}</Text>
          <View style={styles.dividerLine} />
        </View>

        <TextField
          label={t('auth.field.email')}
          placeholder={t('auth.field.emailPlaceholder')}
          showLabel={false}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="next"
          onSubmitEditing={() => {
            passwordRef.current?.focus();
          }}
          submitBehavior="submit"
          error={emailError}
          testID="welcome-email"
        />
        <TextField
          ref={passwordRef}
          label={t('auth.field.password')}
          placeholder={t('auth.field.passwordPlaceholder')}
          showLabel={false}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={() => {
            void handleCreateAccount();
          }}
          error={passwordError}
          hint={t('auth.field.passwordHint')}
          testID="welcome-password"
        />

        <View style={styles.footerRow}>
          <LinkText
            style={styles.link}
            onPress={() => {
              router.push('/forgot-password');
            }}
          >
            {t('auth.forgotPassword')}
          </LinkText>
          <LinkText
            style={styles.muted}
            onPress={() => {
              router.replace('/sign-in');
            }}
          >
            {t('auth.haveAccount')}
          </LinkText>
        </View>
        <View style={styles.policyRow}>
          <LinkText
            style={styles.policy}
            onPress={() => {
              Linking.openURL(privacyPolicyUrl(locale)).catch(() => undefined);
            }}
          >
            {t('about.privacy')}
          </LinkText>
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
    languageRow: {
      flex: 1,
      flexDirection: 'row',
      justifyContent: 'flex-end',
    },
    subtitle: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    socialSection: {
      gap: spacing.sm,
    },
    divider: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    dividerLine: {
      flex: 1,
      height: 1,
      backgroundColor: c.hairline,
    },
    dividerLabel: {
      color: c.muted,
      fontSize: fontSizes.caption,
    },
    footerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      minHeight: 44,
    },
    link: {
      color: c.accentText,
      fontWeight: '700',
      fontSize: fontSizes.bodySmall,
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    policyRow: {
      alignItems: 'center',
    },
    policy: {
      color: c.muted,
      fontSize: fontSizes.caption,
      textDecorationLine: 'underline',
    },
    socialError: {
      color: c.error,
      fontSize: fontSizes.caption,
      fontWeight: '600',
    },
  }),
);
