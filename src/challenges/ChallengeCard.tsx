// The challenge as it stands: its kind and goal, a progress bar a screen reader can read, and one calm line
// for its state (docs/app.md#challenges-srcchallenges).
import { StyleSheet, Text, View } from 'react-native';

import { pluralKey, useI18n } from '../i18n';
import { formatPlanDay } from '../planner/planCache';
import { fonts, fontSizes, radii, spacing } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';
import { challengeTitle, kindName, progressText } from './challengeCopy';
import type { Challenge } from './challengeKinds';
import { daysLeft, type ChallengeState } from './challengeRules';

export function ChallengeCard({
  challenge,
  state,
  done,
  today,
}: {
  challenge: Challenge;
  state: ChallengeState;
  /** Null until the wears load. */
  done: number | null;
  today: string;
}): React.JSX.Element {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const { kind, target } = challenge;
  const title = challengeTitle(challenge, t);
  // A completed challenge reads as full even if a piece has left since; past the target reads as the target.
  const reached = state === 'completed' ? target : Math.min(done ?? 0, target);
  const progress = progressText(kind, reached, target, t);
  const valueText = done === null && state !== 'completed' ? t('challenge.progressUnknown') : progress;
  const until = formatPlanDay(locale, challenge.endsOn);

  let line: string;
  switch (state) {
    case 'running': {
      const left = daysLeft(challenge, today);
      line = t(pluralKey('challenge.daysLeft', left), { count: left, date: until });
      break;
    }
    case 'scheduled':
      line = t('challenge.scheduled', { date: formatPlanDay(locale, challenge.startsOn), end: until });
      break;
    case 'paused':
      line = t('challenge.paused');
      break;
    case 'completed':
      line = t('challenge.completed');
      break;
    case 'ended':
      line = done === null ? t('challenge.endedPlain') : t('challenge.ended', { progress });
      break;
  }

  return (
    <View style={styles.card} testID="challenge-card">
      {/* The kind's short name over the goal: the goal already says what counts. */}
      <Text style={styles.kind}>{kindName(kind, t)}</Text>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <View
        style={styles.track}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={title}
        accessibilityValue={{ min: 0, max: target, now: done === null && state !== 'completed' ? 0 : reached, text: valueText }}
      >
        <View testID="challenge-fill" style={[styles.fill, { width: `${String(Math.round((reached / target) * 100))}%` }]} />
      </View>
      <View style={styles.row}>
        {done === null && state !== 'completed' ? null : <Text style={styles.progress}>{progress}</Text>}
        {/* Android hears a pause, a resume or the completion through this live region; iOS hears the completion's announcement. */}
        <Text style={styles.line} accessibilityLiveRegion="polite">
          {line}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    card: {
      backgroundColor: c.glass[85],
      borderWidth: 1,
      borderColor: c.surface,
      borderRadius: radii.card,
      padding: spacing.md,
      gap: spacing.sm,
      boxShadow: c.shadows.card,
    },
    title: {
      color: c.ink,
      fontSize: fontSizes.title,
      ...fonts.heading,
    },
    kind: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    track: {
      height: 10,
      borderRadius: radii.pill,
      backgroundColor: c.track,
      overflow: 'hidden',
    },
    fill: {
      height: '100%',
      borderRadius: radii.pill,
      backgroundColor: c.accentText,
    },
    // Wraps the state line under the progress when a large text size leaves no room for both.
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      columnGap: spacing.sm,
      rowGap: spacing.xs,
    },
    progress: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    line: {
      flexShrink: 1,
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
  }),
);
