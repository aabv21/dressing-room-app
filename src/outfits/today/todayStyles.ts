// The styles Today's route and its parts share: the card, muted text and the "Not for me" links.
import { StyleSheet } from 'react-native';

import { fontSizes, layout, radii, spacing } from '../../ui/theme';
import { makeStyles } from '../../ui/useTheme';

export const NOT_FOR_ME_HEIGHT = 28;
export const NOT_FOR_ME_SLOP = (layout.minHitTarget - NOT_FOR_ME_HEIGHT) / 2;

export const useTodayStyles = makeStyles((c) =>
  StyleSheet.create({
    card: {
      backgroundColor: c.glass[75],
      borderWidth: 1,
      borderColor: c.glass[95],
      borderRadius: radii.card,
      padding: 10,
      gap: spacing.sm - 2,
      shadowColor: c.shadow,
      shadowOpacity: 0.08,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 6 },
      elevation: 2,
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    notForMe: {
      minHeight: NOT_FOR_ME_HEIGHT,
      justifyContent: 'center',
      alignSelf: 'flex-end',
      paddingHorizontal: spacing.sm,
    },
    notForMeText: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
  }),
);
