// A small banner over every screen once an update is downloaded: Restart now, or Later (the update
// still loads at the next launch).
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import { useUpdateReady } from '../lib/appUpdates';
import { colors, fontSizes, layout, radii, shadows, spacing } from './theme';

export function UpdateBanner({ enabled }: { enabled?: boolean }): React.JSX.Element | null {
  const { t } = useI18n();
  const { top } = useSafeAreaInsets();
  const { ready, restart } = useUpdateReady(enabled === undefined ? {} : { enabled });
  const [dismissed, setDismissed] = useState(false);
  if (!ready || dismissed) return null;

  const restartLabel = t('update.restart');
  const laterLabel = t('update.later');
  return (
    <View style={[styles.wrap, { top: top + spacing.sm }]} pointerEvents="box-none">
      <View style={styles.banner} accessibilityLiveRegion="polite">
        <Text style={styles.message}>{t('update.ready')}</Text>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={laterLabel}
            onPress={() => {
              setDismissed(true);
            }}
            style={styles.action}
          >
            <Text style={styles.later}>{laterLabel}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={restartLabel} onPress={restart} style={[styles.action, styles.restart]}>
            <Text style={styles.restartLabel}>{restartLabel}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
  },
  banner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    boxShadow: shadows.card,
  },
  message: {
    flexShrink: 1,
    color: colors.ink,
    fontSize: fontSizes.bodySmall,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  action: {
    minHeight: layout.minHitTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radii.pill,
  },
  restart: {
    backgroundColor: colors.accent,
  },
  later: {
    color: colors.muted,
    fontSize: fontSizes.bodySmall,
    fontWeight: '700',
  },
  restartLabel: {
    color: colors.onFill,
    fontSize: fontSizes.bodySmall,
    fontWeight: '700',
  },
});
