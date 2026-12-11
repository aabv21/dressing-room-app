// A row's small action (Stats' unused pieces, the wishlist), padded to a 44 pt target by its slop.
import { Pressable, StyleSheet, Text } from 'react-native';

import { fontSizes, layout, radii, spacing } from './theme';
import { makeStyles } from './useTheme';

const HEIGHT = 26;
const SLOP = (layout.minHitTarget - HEIGHT) / 2;

/** `piece` names the row for screen readers: "Donate, Shirt · Navy". */
export function MiniButton({ label, piece, busy, onPress }: { label: string; piece: string; busy: boolean; onPress: () => void }): React.JSX.Element {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${piece}`}
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      hitSlop={{ top: SLOP, bottom: SLOP, left: 2, right: 2 }}
      onPress={onPress}
      style={[styles.mini, busy ? styles.dimmed : null]}
    >
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    mini: {
      minHeight: HEIGHT,
      justifyContent: 'center',
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.hairline,
      backgroundColor: c.surface,
    },
    text: {
      fontSize: fontSizes.caption,
      fontWeight: '700',
      color: c.ink,
    },
    dimmed: {
      opacity: 0.4,
    },
  }),
);
