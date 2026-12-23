// The outfit card's placeholder while the list loads, saying "Still thinking…" on a long wait.
import { StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../../i18n';
import { makeStyles } from '../../ui/useTheme';
import { useWaitStage } from '../../ui/useWaitStage';
import { CardHeader } from './CardHeader';
import { useTodayStyles } from './todayStyles';

export function LoadingCard(): React.JSX.Element {
  const styles = useStyles();
  const shared = useTodayStyles();
  const { t } = useI18n();
  const stage = useWaitStage(true);
  const label = stage === 'start' ? t('today.loading') : t(`wait.${stage}`);
  return (
    <View style={shared.card} accessible accessibilityLabel={label} accessibilityLiveRegion="polite">
      <CardHeader />
      {stage === 'start' ? null : <Text style={[shared.muted, styles.waitText]}>{label}</Text>}
      {[0, 1, 2].map((row) => (
        <View key={row} style={styles.placeholderRow}>
          <View style={styles.placeholderThumb} />
          <View style={styles.placeholderText}>
            <View style={[styles.placeholderBar, styles.placeholderWide]} />
            <View style={styles.placeholderBar} />
          </View>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    waitText: {
      paddingHorizontal: 2,
    },
    placeholderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: c.surface,
      borderRadius: 13,
      paddingVertical: 7,
      paddingHorizontal: 9,
    },
    placeholderThumb: {
      width: 44,
      height: 44,
      borderRadius: 10,
      backgroundColor: c.tint,
    },
    placeholderText: {
      flex: 1,
      gap: 6,
    },
    placeholderBar: {
      height: 10,
      width: '35%',
      borderRadius: 5,
      backgroundColor: c.track,
    },
    placeholderWide: {
      width: '60%',
    },
  }),
);
