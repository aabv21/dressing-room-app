// A full-width choice in a bottom sheet, 48 pt tall like the anchored buttons.
import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, fontSizes, layout, radii, spacing } from './theme';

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

const styles = StyleSheet.create({
  choice: {
    minHeight: layout.ctaHeight,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
  },
  commit: {
    backgroundColor: colors.commit,
  },
  plain: {
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  label: {
    color: colors.ink,
    fontSize: fontSizes.body,
    fontWeight: '700',
  },
  labelCommit: {
    color: colors.onFill,
  },
  disabled: {
    opacity: 0.5,
  },
});
