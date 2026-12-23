import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { useI18n, type MessageKey } from '../i18n';
import { fonts, fontSizes, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import type { FirstOutfitProgress } from './closetSelectors';

const STEPS = 3;

/** The empty closet's goal: the first outfit (top, bottom and shoes, or a one-piece and shoes), with a three-step bar. */
export function GoalCard({ progress }: { progress: FirstOutfitProgress }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const bodyDone = progress.onePiece || (progress.top && progress.bottom);
  const topDone = progress.top || progress.onePiece;
  const bottomDone = progress.bottom || progress.onePiece;
  const done = Number(topDone) + Number(bottomDone) + Number(progress.shoes);
  const text = t('closet.goal.progress', { count: done, goal: STEPS });
  const step = (key: MessageKey, isDone: boolean): React.JSX.Element => (
    <Text
      key={key}
      style={[styles.step, isDone ? styles.stepDone : null]}
      accessibilityLabel={`${t(key)}, ${t(isDone ? 'closet.goal.done' : 'closet.goal.todo')}`}
    >
      {isDone ? '✓ ' : ''}
      {t(key)}
    </Text>
  );
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.title}>{t('closet.goal.title')}</Text>
        <Text style={styles.muted}>{text}</Text>
      </View>
      <View
        style={styles.track}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={t('closet.goal.title')}
        accessibilityValue={{ min: 0, max: STEPS, now: done, text }}
      >
        <LinearGradient
          colors={c.gradients.ai}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.fill, { width: `${String((done / STEPS) * 100)}%` }]}
        />
      </View>
      <View style={styles.steps}>
        {step('closet.goal.top', topDone)}
        {step('closet.goal.bottom', bottomDone)}
        {bodyDone ? null : <Text style={styles.muted}>{t('closet.goal.onePiece')}</Text>}
        {step('closet.goal.shoes', progress.shoes)}
      </View>
      <Text style={styles.muted}>{t('closet.goal.body')}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    steps: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      columnGap: spacing.sm,
      rowGap: spacing.xs,
    },
    step: {
      color: c.muted,
      fontSize: fontSizes.body,
    },
    stepDone: {
      color: c.accentText,
      fontWeight: '700',
    },
    card: {
      backgroundColor: c.glass[80],
      borderWidth: 1,
      borderColor: c.surface,
      borderRadius: 18,
      padding: 14,
      gap: 9,
      boxShadow: c.shadows.goal,
    },
    // Wraps the progress under the title when a large text size leaves no room for both.
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      columnGap: spacing.sm,
    },
    title: {
      flexShrink: 1,
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
    },
    track: {
      height: 8,
      borderRadius: radii.pill,
      backgroundColor: c.track,
      overflow: 'hidden',
    },
    fill: {
      height: '100%',
      borderRadius: radii.pill,
    },
  }),
);
