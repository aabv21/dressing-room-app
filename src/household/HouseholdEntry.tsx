// Profile's Household row: a "coming soon" note while the owner's flag is off, else the way to the Household screen
// (docs/app.md#household-srchousehold). A member keeps the way in with the flag off, to see and leave the household.
import { router } from 'expo-router';
import { ChevronRight, Users } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { pluralKey, useI18n } from '../i18n';
import { fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import { useHousehold } from './HouseholdProvider';

export function HouseholdEntry(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { enabled, household } = useHousehold();

  if (!enabled && household === null) {
    const title = t('profile.household.title');
    const soon = t('profile.household.soon');
    const body = t('profile.household.body');
    return (
      <View style={styles.card} accessible accessibilityLabel={`${title}, ${soon.toLocaleLowerCase()}. ${body}`}>
        <View style={styles.soonRow}>
          <Users size={18} color={c.muted} />
          <View style={styles.text}>
            <View style={styles.head}>
              <Text style={styles.label}>{title}</Text>
              <Text style={styles.soon}>{soon}</Text>
            </View>
            <Text style={styles.muted}>{body}</Text>
          </View>
        </View>
      </View>
    );
  }

  const label = t('profile.household.open');
  const detail =
    household === null
      ? t('profile.household.none')
      : t(pluralKey('profile.household.members', household.members.length), { name: household.name, count: household.members.length });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${detail}`}
      onPress={() => {
        router.push('/household');
      }}
      style={[styles.card, styles.row]}
      testID="profile-household"
    >
      <Users size={18} color={c.ink} />
      <View style={styles.text}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.muted}>{detail}</Text>
      </View>
      <ChevronRight size={18} color={c.muted} />
    </Pressable>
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
      minHeight: layout.minHitTarget + 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    soonRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      paddingVertical: spacing.sm + 2,
    },
    text: {
      flex: 1,
      gap: 2,
      paddingVertical: 4,
    },
    head: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: spacing.sm,
    },
    label: {
      color: c.ink,
      fontSize: fontSizes.body,
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.caption,
    },
    soon: {
      overflow: 'hidden',
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radii.pill,
      backgroundColor: c.tint,
      color: c.accentText,
      fontSize: fontSizes.caption,
      fontWeight: '700',
    },
  }),
);
