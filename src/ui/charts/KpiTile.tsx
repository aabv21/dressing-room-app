import { StyleSheet, Text, View } from 'react-native';

import { useLargeText } from '../layout';
import { fonts, fontSizes, radii, spacing } from '../theme';
import { makeStyles } from '../useTheme';

/** Two to a row; above `LARGE_TEXT_FONT_SCALE` a tile takes the whole row so words don't break mid-word. */
export function KpiTile(props: { value: string; label: string }): React.JSX.Element {
  const styles = useStyles();
  const { value, label } = props;
  const largeText = useLargeText();
  return (
    // One element for a screen reader: "62% of your closet worn this month".
    <View
      style={[styles.tile, largeText ? styles.fullRow : null]}
      accessible
      accessibilityLabel={`${value} ${label}`}
    >
      <Text style={styles.value}>{value}</Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    tile: {
      flexBasis: '48%',
      flexGrow: 1,
      backgroundColor: c.glass[85],
      borderWidth: 1,
      borderColor: c.surface,
      borderRadius: radii.cell + 2,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.sm,
    },
    fullRow: {
      flexBasis: '100%',
    },
    value: {
      fontSize: fontSizes.headline,
      ...fonts.display,
      lineHeight: 22,
      color: c.ink,
    },
    label: {
      fontSize: fontSizes.caption,
      color: c.muted,
      marginTop: 2,
    },
  }),
);
