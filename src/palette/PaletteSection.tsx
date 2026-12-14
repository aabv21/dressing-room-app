// Profile's color palette row: the saved season and a few of its colors, or an invitation to the quiz
// (docs/app.md#the-color-palette-srcpalette).
import { router } from 'expo-router';
import { ChevronRight, Palette } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { useI18n } from '../i18n';
import { fontSizes, layout, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import { paletteOf } from './seasons';

const PREVIEW_DOTS = 4;

export function PaletteSection(): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { t } = useI18n();
  const { profile } = useAuth();
  const season = profile?.color_season ?? null;
  const name = season === null ? null : t(`palette.season.${season}`);

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={name === null ? t('profile.palette.labelEmpty') : t('profile.palette.label', { season: name })}
        accessibilityHint={t('profile.palette.open')}
        onPress={() => {
          router.push('/palette');
        }}
        style={styles.row}
        testID="profile-palette"
      >
        {season === null ? (
          <Palette size={20} color={c.accent} />
        ) : (
          <View style={styles.dots}>
            {paletteOf(season)
              .slice(0, PREVIEW_DOTS)
              .map(({ id, hex }) => (
                <View key={id} style={[styles.dot, { backgroundColor: hex }]} testID="palette-dot" />
              ))}
          </View>
        )}
        <View style={styles.text}>
          <Text style={styles.title}>{name ?? t('profile.palette.find')}</Text>
          <Text style={styles.subtitle}>{season === null ? t('profile.palette.findHint') : t('profile.palette.colors')}</Text>
        </View>
        <ChevronRight size={18} color={c.muted} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    // Profile's own card.
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: 14,
      paddingHorizontal: 14,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 4,
      minHeight: layout.minHitTarget + 12,
      paddingVertical: spacing.sm,
    },
    dots: {
      flexDirection: 'row',
    },
    // Overlapping a little, like a fan of samples.
    dot: {
      width: 18,
      height: 18,
      borderRadius: 9,
      marginRight: -5,
      borderWidth: 1.5,
      borderColor: c.surface,
    },
    text: {
      flex: 1,
      gap: 2,
      paddingLeft: 4,
    },
    title: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    subtitle: {
      color: c.muted,
      fontSize: fontSizes.caption,
    },
  }),
);
