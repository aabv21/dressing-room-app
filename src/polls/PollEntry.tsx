// The Saved segment's way into polls: ask friends which saved outfit to wear, or see the polls already asked.
// Shown only while the owner's `polls` flag is on.
import { router } from 'expo-router';
import { Vote } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import { POLL_MIN_OPTIONS } from '../../supabase/functions/_shared/pollRules.ts';
import { usePollsEnabled } from './usePollsEnabled';

function PillButton({ label, onPress, disabled = false, accent = false }: { label: string; onPress: () => void; disabled?: boolean; accent?: boolean }): React.JSX.Element {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.pill, accent ? styles.pillAccent : null, disabled ? styles.dimmed : null]}
    >
      <Text style={[styles.pillLabel, accent ? styles.pillLabelAccent : null]}>{label}</Text>
    </Pressable>
  );
}

export function PollEntry({ savedCount }: { savedCount: number }): React.JSX.Element | null {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const enabled = usePollsEnabled();
  if (!enabled) return null;
  const canAsk = savedCount >= POLL_MIN_OPTIONS;
  return (
    <View style={styles.card} testID="poll-entry">
      <View style={styles.header}>
        <Vote size={18} color={c.accentText} />
        <Text style={styles.title} accessibilityRole="header">
          {t('poll.entry.title')}
        </Text>
      </View>
      <Text style={styles.text}>{canAsk ? t('poll.entry.text') : t('poll.entry.needTwo')}</Text>
      <View style={styles.actions}>
        <PillButton
          label={t('poll.entry.mine')}
          onPress={() => {
            router.push('/polls');
          }}
        />
        <PillButton
          label={t('poll.entry.ask')}
          accent
          disabled={!canAsk}
          onPress={() => {
            router.push('/new-poll');
          }}
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    card: {
      gap: spacing.sm,
      padding: spacing.sm + 4,
      borderRadius: radii.cell + 2,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    title: {
      flexShrink: 1,
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    text: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'flex-end',
      gap: spacing.sm,
    },
    pill: {
      minHeight: layout.minHitTarget,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.hairline,
      backgroundColor: c.surface,
    },
    pillAccent: {
      borderColor: c.commit,
      backgroundColor: c.commit,
    },
    pillLabel: {
      color: c.ink,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    // A filled pill takes the brand face; the outlined one keeps the system font like a chip.
    pillLabelAccent: {
      color: c.onCommit,
      ...fonts.button,
    },
    dimmed: {
      opacity: 0.45,
    },
  }),
);
