// The back chevron beside a pushed screen's title (rate, garment detail, review).
import { ChevronLeft } from 'lucide-react-native';
import { Pressable, StyleSheet } from 'react-native';

import { layout } from './theme';
import { useTheme } from './useTheme';

export function BackChevron({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }): React.JSX.Element {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      // Narrower than 44 pt so the title sits close to it; the slop keeps the 44 pt target.
      hitSlop={{ left: 8, right: 6 }}
      style={[styles.button, disabled ? styles.disabled : null]}
      onPress={onPress}
    >
      <ChevronLeft size={22} color={c.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 30,
    minHeight: layout.minHitTarget,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  disabled: {
    opacity: 0.4,
  },
});
