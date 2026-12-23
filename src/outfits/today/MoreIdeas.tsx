import { router } from 'expo-router';
import { CalendarDays, Luggage, MessageCircle, ShoppingBag } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../../i18n';
import { fonts, fontSizes, layout, radii, spacing } from '../../ui/theme';
import { makeStyles, useTheme } from '../../ui/useTheme';

/**
 * The other AI helpers, below the outfit so the card keeps its place: the stylist and "Should I buy it?"
 * (otherwise only on For you's header), the planner and trip packing. Pills wrap at large text.
 */
export function MoreIdeas(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const links = [
    { label: t('stylist.entry'), icon: MessageCircle, path: '/stylist' as const },
    { label: t('buyCheck.entry'), icon: ShoppingBag, path: '/buy-check' as const },
    { label: t('today.planAhead'), icon: CalendarDays, path: '/plan' as const },
    { label: t('today.packTrip'), icon: Luggage, path: '/trip' as const },
  ];
  const heading = t('today.moreIdeas');
  return (
    <View style={styles.moreIdeas}>
      <Text style={styles.moreIdeasHeading} accessibilityRole="header" accessibilityLabel={heading}>
        {heading.toUpperCase()}
      </Text>
      <View style={styles.planLinks} testID="more-ideas">
        {links.map(({ label, icon: Icon, path }) => (
          <Pressable
            key={path}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => {
              router.push(path);
            }}
            style={styles.planLink}
          >
            <Icon size={15} color={c.accentText} />
            <Text style={styles.planLinkText}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    moreIdeas: {
      gap: spacing.sm,
    },
    moreIdeasHeading: {
      color: c.muted,
      fontSize: fontSizes.caption,
      ...fonts.heading,
      letterSpacing: 1,
      textAlign: 'center',
    },
    planLinks: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    planLink: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    planLinkText: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
  }),
);
