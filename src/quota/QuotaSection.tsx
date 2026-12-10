// Profile's "Daily AI uses": what's left of each kind today and when they reset.
import { RotateCw } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { colors, fontSizes, layout, spacing } from '../ui/theme';
import { formatResetTime, QUOTA_KINDS, quotaLeft } from './quotaRules';
import { useQuotaStatus } from './quotaStore';

export function QuotaSection(): React.JSX.Element {
  const { t, locale } = useI18n();
  const { status, failed, retry } = useQuotaStatus();

  if (status === null) {
    return (
      <View style={styles.card}>
        {failed ? (
          <View style={styles.failed}>
            <Text style={styles.muted} accessibilityLiveRegion="polite">
              {t('quota.error')}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t('quota.retry')} onPress={retry} style={styles.retry}>
              <RotateCw size={14} color={colors.accentText} />
              <Text style={styles.retryLabel}>{t('quota.retry')}</Text>
            </Pressable>
          </View>
        ) : (
          <Text style={[styles.muted, styles.pending]}>{t('quota.loading')}</Text>
        )}
      </View>
    );
  }

  const extractionReset = status.get('extraction')?.resetsAt ?? null;
  return (
    <View style={styles.card}>
      {QUOTA_KINDS.flatMap((kind) => {
        const count = status.get(kind);
        if (count === undefined) return [];
        const label = t(`quota.kind.${kind}`);
        const value = t('quota.row', { left: quotaLeft(count), limit: count.limit });
        return [
          <View key={kind} style={styles.row} accessible accessibilityLabel={t('quota.rowLabel', { kind: label, text: value })} testID="quota-row">
            <Text style={styles.label}>{label}</Text>
            <Text style={styles.value}>{value}</Text>
          </View>,
        ];
      })}
      <Text style={[styles.muted, styles.note]}>{t('quota.resets')}</Text>
      {extractionReset === null ? null : (
        <Text style={[styles.muted, styles.note]}>{t('quota.resetsAt.extraction', { time: formatResetTime(extractionReset, locale) })}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  // Wraps the value under the label when a large text size leaves no room for both.
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: spacing.sm,
    minHeight: layout.minHitTarget,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  label: {
    flexShrink: 1,
    color: colors.ink,
    fontSize: fontSizes.body,
  },
  value: {
    color: colors.muted,
    fontSize: fontSizes.bodySmall,
    fontWeight: '700',
  },
  muted: {
    color: colors.muted,
    fontSize: fontSizes.caption,
  },
  note: {
    paddingTop: spacing.sm,
  },
  pending: {
    paddingVertical: spacing.sm,
  },
  failed: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    alignItems: 'flex-start',
  },
  retry: {
    minHeight: layout.minHitTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  retryLabel: {
    color: colors.accentText,
    fontSize: fontSizes.bodySmall,
    fontWeight: '700',
  },
});
