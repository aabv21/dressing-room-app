import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Garment } from '../../closet/garmentRepository';
import { useI18n } from '../../i18n';
import type { RequestError } from '../../lib/requestResult';
import { fonts, fontSizes, layout, radii, spacing } from '../../ui/theme';
import { makeStyles } from '../../ui/useTheme';
import { orderPieces, pieceLabel } from '../outfitDisplay';
import { NOT_FOR_ME_HEIGHT, NOT_FOR_ME_SLOP, useTodayStyles } from './todayStyles';

/** "Not for me": don't suggest the combination, or one of its pieces (docs/app.md#outfits-srcoutfits). */
export function NotForMePanel({
  pieces,
  busy,
  error,
  onCombination,
  onPiece,
  onCancel,
}: {
  pieces: readonly Garment[];
  busy: boolean;
  error: RequestError | null;
  onCombination: () => void;
  onPiece: (piece: Garment) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const styles = useStyles();
  const shared = useTodayStyles();
  const { t } = useI18n();
  return (
    <View style={styles.panel} testID="not-for-me">
      <Text style={styles.panelTitle} accessibilityRole="header">
        {t('today.notForMe.title')}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        onPress={onCombination}
        style={[styles.panelButton, busy ? styles.dimmed : null]}
      >
        <Text style={styles.panelButtonText}>{t('today.notForMe.combination')}</Text>
      </Pressable>
      <Text style={shared.muted}>{t('today.notForMe.piece')}</Text>
      <View style={styles.panelPieces}>
        {orderPieces(pieces).map((piece) => {
          const label = pieceLabel(piece, t);
          return (
            <Pressable
              key={piece.id}
              accessibilityRole="button"
              accessibilityLabel={t('today.notForMe.pieceLabel', { piece: label })}
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              hitSlop={NOT_FOR_ME_SLOP}
              onPress={() => {
                onPiece(piece);
              }}
              style={[styles.pieceChip, busy ? styles.dimmed : null]}
            >
              <Text style={styles.pieceChipText}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {error === null ? null : (
        <Text style={styles.panelError} accessibilityRole="alert">
          {t(`today.notForMe.error.${error}`)}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        hitSlop={NOT_FOR_ME_SLOP}
        onPress={onCancel}
        style={shared.notForMe}
      >
        <Text style={shared.notForMeText}>{t('today.notForMe.cancel')}</Text>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    panel: {
      gap: spacing.sm,
      padding: spacing.sm + 2,
      borderRadius: radii.cell,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
    },
    panelTitle: {
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    panelButton: {
      minHeight: layout.minHitTarget,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    panelButtonText: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
      textAlign: 'center',
    },
    panelPieces: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    pieceChip: {
      minHeight: NOT_FOR_ME_HEIGHT,
      justifyContent: 'center',
      paddingHorizontal: spacing.sm + 4,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.hairline,
      backgroundColor: c.surface,
    },
    pieceChipText: {
      color: c.ink,
      fontSize: fontSizes.caption,
      fontWeight: '700',
    },
    panelError: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
    },
    dimmed: {
      opacity: 0.4,
    },
  }),
);
