import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAndroidRipple, pressedStyle, tapHaptic } from './feedback';
import { fontSizes, layout, radii } from './theme';
import { makeStyles } from './useTheme';

const CHIP_HEIGHT = 36;
// The visible chip stays small; hitSlop tops the tap area up to the 44pt minimum.
const VERTICAL_SLOP = (layout.minHitTarget - CHIP_HEIGHT) / 2;

export type ChipOption<T extends string> = {
  value: T;
  label: string;
  /** A color dot before the label. */
  swatch?: string;
  /** What a screen reader says when the label is shorthand ("3 h"). */
  accessibilityLabel?: string;
  disabled?: boolean;
};

/**
 * Pill chips. `multiple` (default) toggles each value; otherwise a radio group where tapping the
 * selected chip clears it. `tone="accent"`: violet outlines and bold labels; `stretch`: equal shares.
 */
export function ChipGroup<T extends string>(props: {
  options: readonly ChipOption<T>[];
  selected: readonly T[];
  onChange: (next: T[]) => void;
  multiple?: boolean;
  tone?: 'commit' | 'accent';
  stretch?: boolean;
  /** Default true; false keeps every chip on one line (inside a horizontal scroller). */
  wrap?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}): React.JSX.Element {
  const androidRipple = useAndroidRipple();
  const styles = useStyles();
  const {
    options,
    selected,
    onChange,
    multiple = true,
    tone = 'commit',
    stretch = false,
    wrap = true,
    accessibilityLabel,
    testID,
  } = props;
  const accent = tone === 'accent';

  function toggle(value: T): void {
    const isOn = selected.includes(value);
    if (multiple) {
      onChange(isOn ? selected.filter((entry) => entry !== value) : [...selected, value]);
      return;
    }
    onChange(isOn ? [] : [value]);
  }

  return (
    <View
      style={[styles.wrap, wrap ? null : styles.nowrap]}
      accessibilityRole={multiple ? undefined : 'radiogroup'}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      {options.map((option) => {
        const isOn = selected.includes(option.value);
        const disabled = option.disabled === true;
        return (
          <Pressable
            key={option.value}
            accessibilityRole={multiple ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: isOn, selected: isOn, disabled }}
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            disabled={disabled}
            hitSlop={{ top: VERTICAL_SLOP, bottom: VERTICAL_SLOP, left: 2, right: 2 }}
            onPress={() => {
              tapHaptic('selection');
              toggle(option.value);
            }}
            android_ripple={androidRipple}
            style={({ pressed }) => [
              styles.chip,
              accent ? styles.chipAccent : null,
              stretch ? styles.stretch : null,
              isOn ? styles.chipOn : null,
              disabled ? styles.disabled : null,
              pressed && Platform.OS === 'ios' && pressedStyle,
            ]}
          >
            {option.swatch === undefined ? null : (
              <View style={[styles.swatch, { backgroundColor: option.swatch }]} />
            )}
            <Text style={[styles.label, accent ? styles.labelAccent : null, isOn ? styles.labelOn : null]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    wrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: 6,
      rowGap: layout.minHitTarget - CHIP_HEIGHT,
    },
    nowrap: {
      flexWrap: 'nowrap',
    },
    chip: {
      minHeight: CHIP_HEIGHT,
      paddingHorizontal: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: radii.pill,
    },
    chipOn: {
      backgroundColor: c.selected,
      borderColor: c.selected,
    },
    chipAccent: {
      borderColor: c.tintBorder,
    },
    stretch: {
      flexGrow: 1,
      flexBasis: 0,
    },
    disabled: {
      opacity: 0.4,
    },
    swatch: {
      width: 12,
      height: 12,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: c.swatchEdge,
    },
    label: {
      color: c.ink,
      fontSize: fontSizes.bodySmall,
    },
    labelAccent: {
      fontWeight: '700',
    },
    labelOn: {
      color: c.onFill,
      fontWeight: '700',
    },
  }),
);
