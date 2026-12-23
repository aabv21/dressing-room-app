// A full-width choice in a bottom sheet, 48 pt tall like the anchored buttons.
import { Pressable, StyleSheet, Text } from 'react-native';

import { fonts, fontSizes, layout, radii, spacing } from './theme';
import { makeStyles } from './useTheme';

export function SheetChoice({
  label,
  tone,
  onPress,
  disabled = false,
}: {
  label: string;
  tone: 'commit' | 'plain' | 'quiet';
  onPress: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.choice,
        tone === 'commit' ? styles.commit : tone === 'plain' ? styles.plain : null,
        disabled ? styles.disabled : null,
      ]}
    >
      <Text style={[styles.label, tone === 'commit' ? styles.labelCommit : null]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    choice: {
      minHeight: layout.ctaHeight,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
    },
    commit: {
      backgroundColor: c.commit,
    },
    plain: {
      borderWidth: 1,
      borderColor: c.hairline,
    },
    label: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    labelCommit: {
      color: c.onCommit,
      ...fonts.button,
    },
    disabled: {
      opacity: 0.5,
    },
  }),
);
