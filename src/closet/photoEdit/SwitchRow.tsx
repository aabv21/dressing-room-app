// A switch with its label and hint on the photo tools' dark screens: the photo editor and "Several from one
// photo". The whole row is one 44 pt control (docs/app.md#the-photo-editor-srcclosetphotoedit).
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { fontSizes, layout, spacing } from '../../ui/theme';
import { makeStyles, useTheme } from '../../ui/useTheme';

/**
 * `accessibilityLabel`: when the visible label repeats on a screen (one per piece), the one that says whose
 * it is. `showHint: false` keeps the hint for screen readers only, for a screen that says it once above.
 * `disabled`: shown dimmed and ignores taps, as while a screen's work is under way.
 */
export function SwitchRow({
  label,
  hint,
  value,
  onChange,
  testID,
  accessibilityLabel = label,
  showHint = true,
  disabled = false,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (next: boolean) => void;
  testID: string;
  accessibilityLabel?: string;
  showHint?: boolean;
  disabled?: boolean;
}): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  // The whole row is the switch: its label toggles it too, and the row is the 44 pt target.
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={hint}
      accessibilityState={{ checked: value, disabled }}
      testID={testID}
      disabled={disabled}
      onPress={() => {
        onChange(!value);
      }}
      style={[styles.switchRow, disabled ? styles.dimmed : null]}
    >
      <View style={styles.switchText}>
        <Text style={styles.label}>{label}</Text>
        {showHint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <Switch
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID={`${testID}-switch`}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        thumbColor={c.onFill}
        trackColor={{ true: c.accentBright, false: c.nightTrack }}
        ios_backgroundColor={c.nightTrack}
      />
    </Pressable>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.minHitTarget,
      paddingVertical: spacing.xs,
    },
    switchText: {
      flex: 1,
      gap: 2,
    },
    dimmed: {
      opacity: 0.4,
    },
    label: {
      color: c.onFill,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    hint: {
      color: c.mutedOnDark,
      fontSize: fontSizes.bodySmall,
    },
  }),
);
