import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useLargeText } from '../layout';
import { fonts, fontSizes, layout, radii, spacing } from '../theme';
import { makeStyles } from '../useTheme';

/**
 * Two to a row; above `LARGE_TEXT_FONT_SCALE` a tile takes the whole row so words don't break mid-word.
 * With `onPress` it's one link (Stats' challenge tile).
 */
export function KpiTile(props: {
  value: string;
  label: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  /** The label is a polite live region: TalkBack reads it when it changes (iOS hears an announcement instead). */
  liveLabel?: boolean;
  testID?: string;
}): React.JSX.Element {
  const styles = useStyles();
  const { value, label, onPress, liveLabel = false, testID } = props;
  const largeText = useLargeText();
  // One element for a screen reader: "62% of your closet worn this month".
  const a11yLabel = props.accessibilityLabel ?? `${value} ${label}`;
  const content = (
    <>
      <Text style={styles.value}>{value}</Text>
      <Text style={styles.label} accessibilityLiveRegion={liveLabel ? 'polite' : 'none'}>
        {label}
      </Text>
    </>
  );
  const tileStyle = [styles.tile, largeText ? styles.fullRow : null];
  if (onPress === undefined) {
    return (
      <View style={tileStyle} accessible accessibilityLabel={a11yLabel} testID={testID}>
        {content}
      </View>
    );
  }
  return (
    <Pressable style={[tileStyle, styles.link]} accessibilityRole="link" accessibilityLabel={a11yLabel} onPress={onPress} testID={testID}>
      {content}
    </Pressable>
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
    link: {
      minHeight: layout.minHitTarget,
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
