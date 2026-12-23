// The outfit card's header: the lucky-list label, then Listen, Share and "How does it look?".
import { Dices, Share2, Sparkles } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../../i18n';
import { fonts, fontSizes, layout, radii, spacing } from '../../ui/theme';
import { makeStyles, useTheme } from '../../ui/useTheme';
import { ListenButton } from '../../voice/ListenButton';

const CHIP_AI_HEIGHT = 28;
const CHIP_SLOP = (layout.minHitTarget - CHIP_AI_HEIGHT) / 2;

export function CardHeader({
  onRate,
  onShare,
  listenText,
}: {
  onRate?: () => void;
  onShare?: () => void;
  listenText?: string;
}): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <View style={styles.cardHeader}>
      <View style={styles.cardLabel}>
        <Dices size={14} color={c.muted} />
        <Text style={styles.cardTitle}>{t('today.lucky')}</Text>
      </View>
      <View style={styles.cardActions}>
        {listenText === undefined ? null : <ListenButton text={listenText} size={CHIP_AI_HEIGHT} />}
        {onShare === undefined ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('share.action')}
            onPress={onShare}
            // A 28 pt circle: the slop reaches 44 pt everywhere but toward the rate chip beside it.
            hitSlop={{ top: CHIP_SLOP, bottom: CHIP_SLOP, left: CHIP_SLOP, right: spacing.xs }}
            style={styles.shareChip}
          >
            <Share2 size={13} color={c.accentText} />
          </Pressable>
        )}
        {onRate === undefined ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('today.rate')}
            onPress={onRate}
            hitSlop={{ top: (layout.minHitTarget - CHIP_AI_HEIGHT) / 2, bottom: (layout.minHitTarget - CHIP_AI_HEIGHT) / 2 }}
            style={styles.chipAi}
          >
            <Sparkles size={11} color={c.accentText} fill={c.accentText} />
            <Text style={styles.chipAiLabel}>{t('today.rate')}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    // Wraps the chip under the label when a large text size leaves no room for both on one line.
    cardHeader: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: CHIP_AI_HEIGHT,
    },
    cardLabel: {
      flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    chipAi: {
      minHeight: CHIP_AI_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.accentBorder,
      borderRadius: radii.pill,
    },
    // The share and rate chips stay together on the right, wrapping under the label at a large text size.
    cardActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
    },
    shareChip: {
      minHeight: CHIP_AI_HEIGHT,
      minWidth: CHIP_AI_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.accentBorder,
      borderRadius: radii.pill,
    },
    cardTitle: {
      flexShrink: 1,
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    chipAiLabel: {
      color: c.accentText,
      fontSize: fontSizes.caption,
      fontWeight: '700',
    },
  }),
);
