// A season's 12 swatches, each named under its color, so none is told by its color alone.
import { StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { fontSizes, spacing } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';
import { type ColorSeason, paletteOf } from './seasons';

const CHIP_SIZE = 48;

export function SwatchGrid({ season }: { season: ColorSeason }): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <View style={styles.grid}>
      {paletteOf(season).map(({ id, hex }) => {
        const name = t(`palette.color.${id}`);
        return (
          <View key={id} style={styles.cell} accessible accessibilityLabel={name} testID="palette-swatch">
            {/* The swatch's own color is data, the same in every scheme. */}
            <View style={[styles.chip, { backgroundColor: hex }]} />
            <Text style={styles.name} numberOfLines={2}>
              {name}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      rowGap: spacing.md,
    },
    // Four to a row; a long name wraps under its own chip.
    cell: {
      width: '25%',
      alignItems: 'center',
      gap: spacing.xs + 2,
      paddingHorizontal: 2,
    },
    chip: {
      width: CHIP_SIZE,
      height: CHIP_SIZE,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.swatchEdge,
    },
    name: {
      color: c.ink,
      fontSize: fontSizes.caption,
      textAlign: 'center',
    },
  }),
);
