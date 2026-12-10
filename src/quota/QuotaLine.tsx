// An AI entry point's "3 of 10 left today", shown only when few or none are left (`showQuotaLine`).
import { type StyleProp, StyleSheet, Text, type TextStyle } from 'react-native';

import { pluralKey, useI18n } from '../i18n';
import { colors, fontSizes } from '../ui/theme';
import type { QuotaKind } from './quotaRules';
import { quotaLeft, showQuotaLine } from './quotaRules';
import { useQuota } from './quotaStore';

export function QuotaLine({ kind, style }: { kind: QuotaKind; style?: StyleProp<TextStyle> }): React.JSX.Element | null {
  const { t } = useI18n();
  const count = useQuota(kind);
  if (count === null || !showQuotaLine(count)) return null;
  const left = quotaLeft(count);
  const text = left === 0 ? t('quota.none') : t(pluralKey('quota.left', left), { left, limit: count.limit });
  return (
    <Text
      style={[styles.line, style]}
      accessibilityLabel={t('quota.label', { kind: t(`quota.kind.${kind}`), text })}
      accessibilityLiveRegion="polite"
    >
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  line: {
    color: colors.muted,
    fontSize: fontSizes.caption,
  },
});
