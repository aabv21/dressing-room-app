import { Pressable, StyleSheet, Text } from 'react-native';
import type { StyleProp, TextStyle } from 'react-native';

import { layout } from './theme';

/** A text link with a 44pt tap target: `Text` doesn't take `hitSlop` in this RN version's types. `role` "button" for an action. */
export function LinkText(props: {
  children: string;
  onPress: () => void;
  style?: StyleProp<TextStyle>;
  disabled?: boolean;
  role?: 'link' | 'button';
}): React.JSX.Element {
  const { children, onPress, style, disabled = false, role = 'link' } = props;
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.hitArea}
      hitSlop={6}
    >
      <Text style={[style, disabled ? styles.disabled : null]}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hitArea: {
    minHeight: layout.minHitTarget,
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.5,
  },
});
