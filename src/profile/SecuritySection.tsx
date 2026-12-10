// Profile's "Sign-in and security": change the password or the email of an email account; a Google or
// Apple account manages both with its provider (docs/app.md#sign-in-and-security-srcauth).
import { router, useIsFocused } from 'expo-router';
import { ChevronRight, KeyRound, Mail } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { loadSecurityState, type SecurityState } from '../auth/accountSecurity';
import { useI18n } from '../i18n';
import { colors, fontSizes, layout, spacing } from '../ui/theme';

function Row({ label, icon: Icon, onPress }: { label: string; icon: typeof Mail; onPress: () => void }): React.JSX.Element {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.row}>
      <Icon size={18} color={colors.ink} />
      <Text style={styles.label}>{label}</Text>
      <ChevronRight size={18} color={colors.muted} />
    </Pressable>
  );
}

export function SecuritySection(): React.JSX.Element | null {
  const { t } = useI18n();
  const focused = useIsFocused();
  const [state, setState] = useState<SecurityState | null>(null);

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
  return (
    <View style={styles.card}>
      {state.pendingEmail === null ? null : (
        <Text style={[styles.muted, styles.line]} accessibilityLiveRegion="polite">
          {t('security.pending', { email: state.pendingEmail })}
        </Text>
      )}
      <Row
        label={t('security.changePassword')}
        icon={KeyRound}
        onPress={() => {
          router.push('/change-password');
        }}
      />
      <View style={styles.divider} />
      <Row
        label={state.pendingEmail === null ? t('security.changeEmail') : t('security.confirmEmail')}
        icon={Mail}
        onPress={() => {
          router.push('/change-email');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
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
    color: colors.ink,
    fontSize: fontSizes.body,
  },
  muted: {
    color: colors.muted,
    fontSize: fontSizes.bodySmall,
    lineHeight: 18,
  },
  line: {
    paddingVertical: spacing.sm,
  },
  divider: {
    height: 1,
    backgroundColor: colors.hairline,
  },
});
