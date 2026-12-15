import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAndroidRipple, pressedStyle, tapHaptic } from '../ui/feedback';
import { fontSizes, layout, radii, textScale } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';

const SEGMENT_HEIGHT = 34;
const PADDING = 3;
// The pill stays thin; hitSlop tops each segment up to the 44 pt minimum.
const VERTICAL_SLOP = (layout.minHitTarget - SEGMENT_HEIGHT) / 2;

export type SegmentOption<T extends string> = { value: T; label: string };

/** A pill segmented control (Items | Stats | Diary), one tab per option; `tone="dark"` on a dark screen. */
export function SegmentTabs<T extends string>(props: {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  accessibilityLabel: string;
  tone?: 'light' | 'dark';
}): React.JSX.Element {
  const androidRipple = useAndroidRipple();
  const styles = useStyles();
  const { options, value, onChange, accessibilityLabel, tone = 'light' } = props;
  const dark = tone === 'dark';
  return (
    <View style={[styles.track, dark ? styles.trackDark : null]} accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            // The label's size is capped and shrinks to fit its share of the pill (es "Estadísticas" among five
            // segments, or a large font); a long press shows it enlarged (iOS).
            accessibilityShowsLargeContentViewer
            accessibilityLargeContentTitle={option.label}
            hitSlop={{ top: VERTICAL_SLOP, bottom: VERTICAL_SLOP, left: 0, right: 0 }}
            onPress={() => {
              if (!selected) {
                tapHaptic('selection');
                onChange(option.value);
              }
            }}
            android_ripple={androidRipple}
            style={({ pressed }) => [styles.segment, selected ? styles.segmentOn : null, pressed && Platform.OS === 'ios' && pressedStyle]}
          >
            <Text
              style={[styles.label, dark ? styles.labelDark : null, selected ? styles.labelOn : null]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              maxFontSizeMultiplier={textScale.compact}
            >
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
    track: {
      flexDirection: 'row',
      padding: PADDING,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.surface,
      backgroundColor: c.glass[70],
    },
    // On a dark screen the glass pill would wash the unselected label out: a dark pill with light ink.
    trackDark: {
      borderColor: c.inkSoft,
      backgroundColor: c.night,
    },
    segment: {
      flex: 1,
      minHeight: SEGMENT_HEIGHT,
      paddingHorizontal: 4,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.pill,
    },
    segmentOn: {
      backgroundColor: c.selected,
    },
    label: {
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
      color: c.muted,
    },
    labelDark: {
      color: c.mutedOnDark,
    },
    labelOn: {
      color: c.onFill,
    },
  }),
);
