// The first automatic laundry move explains itself once, with Undo (docs/app.md#the-closet-srccloset).
import { WashingMachine } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { pluralKey, useI18n } from '../i18n';
import { pieceLabel } from '../outfits/outfitDisplay';
import { announceForAccessibility } from '../ui/a11y';
import { useLargeText } from '../ui/layout';
import { colors, fontSizes, layout, radii, spacing } from '../ui/theme';
import { bulkOutcomeText } from './bulkOutcome';
import { useCloset } from './ClosetProvider';
import { updateGarments } from './garmentRepository';
import { useLaundryNote } from './laundryNoteFlag';

export function LaundryNote(): React.JSX.Element | null {
  const { t } = useI18n();
  const { userId } = useAuth();
  const { garments, patchLocal, refresh } = useCloset();
  const { pieces, visible, dismiss } = useLaundryNote(userId, garments);
  const largeText = useLargeText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!visible) return null;

  const undo = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const result = await updateGarments(
      pieces.map((g) => g.id),
      { status: 'available' },
    );
    setBusy(false);
    if (result.done.length > 0) {
      patchLocal(result.done, { status: 'available' });
      void refresh();
    }
    if (result.failed.length > 0) {
      const { text } = bulkOutcomeText('available', result, t);
      setError(text);
      announceForAccessibility(text);
      return;
    }
    announceForAccessibility(t('closet.bulk.undone'));
    dismiss();
  };

  const names = pieces.map((g) => pieceLabel(g, t)).join(', ');
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <View style={styles.head}>
        <WashingMachine size={18} color={colors.accentText} />
        <Text style={styles.body}>{t(pluralKey('laundry.note', pieces.length), { pieces: names })}</Text>
      </View>
      {error === null ? null : <Text style={styles.error}>{error}</Text>}
      <View style={[styles.buttons, largeText ? styles.stacked : null]} testID="laundry-note-buttons">
        <Pressable
          accessibilityRole="button"
          accessibilityHint={t('closet.bulk.undoHint')}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={() => {
            void undo();
          }}
          style={styles.button}
        >
          <Text style={styles.buttonText}>{t('laundry.note.undo')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={dismiss}
          style={[styles.button, styles.primary]}
        >
          <Text style={[styles.buttonText, styles.primaryText]}>{t('laundry.note.ok')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    padding: 14,
    borderRadius: radii.cell,
    borderWidth: 1,
    borderColor: colors.tintBorder,
    backgroundColor: colors.tint,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  body: {
    flex: 1,
    color: colors.ink,
    fontSize: fontSizes.body,
  },
  error: {
    color: colors.error,
    fontSize: fontSizes.bodySmall,
    fontWeight: '600',
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  // Above the large-text scale each button takes a full row, so neither is pushed off the card.
  stacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  button: {
    minHeight: layout.minHitTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.surface,
  },
  buttonText: {
    color: colors.accentText,
    fontSize: fontSizes.body,
    fontWeight: '700',
  },
  primary: {
    borderColor: colors.commit,
    backgroundColor: colors.commit,
  },
  primaryText: {
    color: colors.onFill,
  },
});
