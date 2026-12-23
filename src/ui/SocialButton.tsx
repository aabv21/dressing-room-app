import * as AppleAuthentication from 'expo-apple-authentication';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { AppleLogo } from './AppleLogo';
import { fonts, fontSizes, layout, radii } from './theme';
import { makeStyles, useTheme } from './useTheme';

// Apple requires "Continue with Apple" wherever Google sign-in is offered on iOS. There it's Apple's native
// button: App Review-safe (exact logo, titles, proportions) and accessible. Accepted deviation: it uses
// Apple's type size/weight and follows the device language (`supportedLocales` in `app.json`), not the
// in-app `LanguageToggle`. Android has no native one, so it gets Apple's black style drawn to Apple's
// custom-button rules; the screen decides whether Apple is offered there (docs/app.md#sign-in-with-apple-on-android).
export function SocialButton(props: {
  provider: 'apple' | 'google';
  onPress: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { provider, onPress, disabled = false } = props;
  const { t } = useI18n();

  if (provider === 'apple') {
    if (Platform.OS !== 'ios') {
      const appleLabel = t('auth.social.apple');
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          accessibilityLabel={appleLabel}
          disabled={disabled}
          onPress={onPress}
          style={[styles.button, styles.appleWebButton, disabled ? styles.disabled : null]}
        >
          <View style={styles.row}>
            <AppleLogo size={APPLE_LOGO_SIZE} color={c.onAppleFill} />
            <Text style={styles.appleWebLabel}>{appleLabel}</Text>
          </View>
        </Pressable>
      );
    }
    return (
      <View style={disabled ? styles.disabled : null} pointerEvents={disabled ? 'none' : 'auto'}>
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={radii.pill}
          style={styles.appleButton}
          onPress={onPress}
        />
      </View>
    );
  }

  const label = t('auth.social.google');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, styles.googleButton, disabled ? styles.disabled : null]}
    >
      <View style={styles.row}>
        <Text style={styles.googleGlyph}>G</Text>
        <Text style={styles.googleLabel}>{label}</Text>
      </View>
    </Pressable>
  );
}

/** The logo's glyph about the title's cap height, as in Apple's own button. */
const APPLE_LOGO_SIZE = 18;

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    button: {
      minHeight: layout.ctaHeight,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    appleButton: {
      height: layout.ctaHeight,
      width: '100%',
    },
    appleWebButton: {
      backgroundColor: c.appleFill,
    },
    // Wraps inside the pill at large text sizes, like Google's.
    appleWebLabel: {
      ...fonts.button,
      flexShrink: 1,
      textAlign: 'center',
      fontSize: fontSizes.appleTitle,
      color: c.onAppleFill,
    },
    googleButton: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
    },
    disabled: {
      opacity: 0.5,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    googleGlyph: {
      fontWeight: '800',
      fontSize: fontSizes.body,
      color: c.ink,
    },
    // Wraps inside the pill at large text sizes instead of spilling past its edges.
    googleLabel: {
      flexShrink: 1,
      textAlign: 'center',
      fontWeight: '700',
      fontSize: fontSizes.body,
      color: c.ink,
    },
  }),
);
