import { StyleSheet, View } from 'react-native';

import { useI18n } from '../i18n';
import { radii } from './theme';
import { makeStyles } from './useTheme';

const TOTAL_STEPS = 3;
const STEPS = [1, 2, 3] as const;

export function StepBar({ step }: { step: 1 | 2 | 3 }): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('onboarding.step', { step, total: TOTAL_STEPS })}
      accessibilityValue={{ min: 1, max: TOTAL_STEPS, now: step }}
      testID="step-bar"
    >
      {STEPS.map((segment) => (
        <View
          key={segment}
          style={[styles.segment, segment <= step ? styles.segmentOn : null]}
          testID={segment <= step ? 'step-bar-segment-on' : 'step-bar-segment-off'}
        />
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    row: {
      flex: 1,
      flexDirection: 'row',
      gap: 4,
      paddingVertical: 4,
    },
    segment: {
      flex: 1,
      height: 5,
      borderRadius: radii.pill,
      backgroundColor: c.track,
    },
    segmentOn: {
      backgroundColor: c.accent,
    },
  }),
);
