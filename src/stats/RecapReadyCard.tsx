// Today's one-time offer of last month's recap, in a month's first days (docs/app.md#the-recap).
import { router, useIsFocused } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';
import { loggedDays, RECAP_MIN_DAYS, recapPeriod } from './recap';
import { markRecapSeen, useRecapSeen } from './recapCardFlag';
import { monthName } from './recapText';
import { useWears } from './useWears';

/** The card shows up to this day of the month. */
const LAST_DAY = 7;

/** `day`: Today's local day. Last month's outfits are read only while the card could show. */
export function RecapReadyCard({ userId, day }: { userId: string; day: string }): React.JSX.Element | null {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const focused = useIsFocused();
  const { from, to } = recapPeriod('lastMonth', day);
  const month = from.slice(0, 7);
  const due = useRecapSeen(userId) !== month && Number(day.slice(8, 10)) <= LAST_DAY;
  const { wears } = useWears(from, to, { enabled: focused && due, record: 'none' });
  if (!due || wears === null || loggedDays(wears, from, to) < RECAP_MIN_DAYS) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        {t('recap.card.title', { month: monthName(month, locale) })}
      </Text>
      <View style={styles.buttons}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            markRecapSeen(userId, month);
          }}
          style={[styles.button, styles.secondary]}
        >
          <Text style={styles.secondaryLabel}>{t('recap.card.dismiss')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            // The recap itself marks the month once it shows it, so a failed load doesn't use up the offer.
            router.push('/recap');
          }}
          style={[styles.button, styles.primary]}
        >
          <Text style={styles.primaryLabel}>{t('recap.card.open')}</Text>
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
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    secondaryLabel: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
  }),
);
