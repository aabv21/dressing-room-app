// Profile's "Sign-in and security": change the password or the email of an email account; a Google or
// Apple account manages both with its provider (docs/app.md#sign-in-and-security-srcauth).
import { router, useIsFocused } from 'expo-router';
import { ChevronRight, KeyRound, Mail } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchEmailChangeEnabled, loadSecurityState, type SecurityState } from '../auth/accountSecurity';
import { useI18n } from '../i18n';
import { fontSizes, layout, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

function Row({ label, icon: Icon, onPress }: { label: string; icon: typeof Mail; onPress: () => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.row}>
      <Icon size={18} color={c.ink} />
      <Text style={styles.label}>{label}</Text>
      <ChevronRight size={18} color={c.muted} />
    </Pressable>
  );
}

export function SecuritySection(): React.JSX.Element | null {
  const styles = useStyles();
  const { t } = useI18n();
  const focused = useIsFocused();
  const [state, setState] = useState<SecurityState | null>(null);
  const [emailChange, setEmailChange] = useState(false);

  // Read again on each visit: a change confirmed from an email link, or on another phone, shows up.
  useEffect(() => {
    if (!focused) return undefined;
    let current = true;
    loadSecurityState().then(
      (next) => {
        if (current) setState(next);
      },
      () => undefined,
    );
    fetchEmailChangeEnabled().then(
      (enabled) => {
        if (current) setEmailChange(enabled);
      },
      () => {
        if (current) setEmailChange(false);
      },
    );
    return () => {
      current = false;
    };
  }, [focused]);

  if (state === null) return null;
  if (!state.hasPassword) {
    const key =
      state.providers.length > 1 ? 'security.social.both' : state.providers[0] === 'apple' ? 'security.social.apple' : 'security.social.google';
    return (
      <View style={styles.card}>
        <Text style={[styles.muted, styles.line]}>{t(key)}</Text>
      </View>
    );
  }
  // While the server keeps email changes off, nothing about them shows, a change left pending included.
  const pending = emailChange ? state.pendingEmail : null;
  return (
    <View style={styles.card}>
      {pending === null ? null : (
        <Text style={[styles.muted, styles.line]} accessibilityLiveRegion="polite">
          {t('security.pending', { email: pending })}
        </Text>
      )}
      <Row
        label={t('security.changePassword')}
        icon={KeyRound}
        onPress={() => {
          router.push('/change-password');
        }}
      />
      {emailChange ? (
        <>
          <View style={styles.divider} />
          <Row
            label={pending === null ? t('security.changeEmail') : t('security.confirmEmail')}
            icon={Mail}
            onPress={() => {
              router.push('/change-email');
            }}
          />
        </>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 6,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.minHitTarget + 4,
      paddingVertical: spacing.xs,
    },
    label: {
      flex: 1,
      color: c.ink,
      fontSize: fontSizes.body,
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
    },
    line: {
      paddingVertical: spacing.sm,
    },
    divider: {
      height: 1,
      backgroundColor: c.hairline,
    },
  }),
);
