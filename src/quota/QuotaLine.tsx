// An entry point's "3 of 10 left today", shown only when few or none are left (`showQuotaLine`), or always.
import { type StyleProp, StyleSheet, Text, type TextStyle } from 'react-native';

import { pluralKey, useI18n } from '../i18n';
import { fontSizes } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';
import type { QuotaKind } from './quotaRules';
import { formatResetTime, quotaLeft, showQuotaLine } from './quotaRules';
import { useQuota } from './quotaStore';

/** `always`: show the count however many are left (a kind with few a day, such as polls). */
export function QuotaLine({ kind, style, always = false }: { kind: QuotaKind; style?: StyleProp<TextStyle>; always?: boolean }): React.JSX.Element | null {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const count = useQuota(kind);
  if (count === null || !(always || showQuotaLine(count))) return null;
  const left = quotaLeft(count);
  let text = t(pluralKey('quota.left', left), { left, limit: count.limit });
  if (left === 0) {
    // A counter the server moved to the UTC day (a phone date over a day off) resets at that instant.
    text = count.resetsAt === null ? t('quota.none') : t('quota.noneAt', { time: formatResetTime(count.resetsAt, locale) });
  }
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

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    line: {
      color: c.muted,
      fontSize: fontSizes.caption,
    },
  }),
);
