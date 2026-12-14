// Today's one-time offer of the daily reminder after a first wear; "Yes" takes Profile's switch path.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { announceForAccessibility } from '../ui/a11y';
import { OpenSettingsLink } from '../ui/OpenSettingsLink';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';
import { turnOnReminder } from './dailyReminder';
import { markReminderPromptAsked, useReminderPromptDue } from './reminderPrompt';
import { formatReminderTime, useReminderSettings } from './reminderStore';

export function ReminderPromptCard({ userId }: { userId: string }): React.JSX.Element | null {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const due = useReminderPromptDue(userId);
  const [busy, setBusy] = useState(false);
  // Kept after the answer is stored, so a refusal stays explained until the card is closed.
  const [problem, setProblem] = useState<'denied' | 'failed' | null>(null);
  const settings = useReminderSettings(userId);
  const time = { hour: settings.hour, minute: settings.minute };

  async function accept(): Promise<void> {
    // Stored before the system prompt: a kill while it's up must not ask again.
    markReminderPromptAsked(userId);
    setBusy(true);
    const outcome = await turnOnReminder(userId, time, locale);
    setBusy(false);
    if (outcome === 'on') {
      announceForAccessibility(t('reminder.on', { time: formatReminderTime(time, locale) }));
      return;
    }
    const message = t(outcome === 'denied' ? 'reminder.denied' : 'reminder.failed');
    setProblem(outcome);
    announceForAccessibility(message);
  }

  if (problem !== null) {
    return (
      <View style={styles.card} accessibilityLiveRegion="polite">
        <Text style={styles.error}>{t(problem === 'denied' ? 'reminder.denied' : 'reminder.failed')}</Text>
        {problem === 'denied' ? <OpenSettingsLink /> : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setProblem(null);
          }}
          style={[styles.button, styles.secondary]}
        >
          <Text style={styles.secondaryLabel}>{t('reminder.prompt.close')}</Text>
        </Pressable>
      </View>
    );
  }
  if (!due && !busy) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        {t('reminder.prompt.title')}
      </Text>
      <Text style={styles.body}>{t('reminder.prompt.body', { time: formatReminderTime(time, locale) })}</Text>
      <View style={styles.buttons}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={() => {
            markReminderPromptAsked(userId);
          }}
          style={[styles.button, styles.secondary, busy ? styles.dimmed : null]}
        >
          <Text style={styles.secondaryLabel}>{t('reminder.prompt.notNow')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          onPress={() => {
            void accept();
          }}
          style={[styles.button, styles.primary, busy ? styles.dimmed : null]}
        >
          <Text style={styles.primaryLabel}>{t('reminder.prompt.yes')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    card: {
      gap: spacing.sm,
      padding: spacing.sm + 4,
      borderRadius: radii.cell,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
    },
    title: {
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    body: {
      color: c.ink,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
    },
    error: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
      fontWeight: '600',
    },
    // Wraps the two buttons onto two lines at a large text size instead of squeezing them.
    buttons: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'flex-end',
      gap: spacing.sm,
    },
    button: {
      minHeight: layout.minHitTarget,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
    },
    primary: {
      backgroundColor: c.commit,
    },
    primaryLabel: {
      color: c.onCommit,
      fontSize: fontSizes.body,
      ...fonts.button,
    },
    secondary: {
      alignSelf: 'flex-end',
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    secondaryLabel: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    dimmed: {
      opacity: 0.5,
    },
  }),
);
