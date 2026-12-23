// The stacked outfit for Today's card and the rating: each piece's thumbnail, label and wear count,
// outerwear first. The caller provides the surrounding card.
import { Image } from 'expo-image';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Garment } from '../closet/garmentRepository';
import { formatWearCount, useI18n } from '../i18n';
import { fontSizes, spacing } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';
import { orderPieces, pieceLabel } from './outfitDisplay';

function PieceRow({
  garment,
  thumbUrl,
  compact,
}: {
  garment: Garment;
  thumbUrl: string | undefined;
  compact: boolean;
}): React.JSX.Element {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const label = pieceLabel(garment, t);
  const wears = formatWearCount(garment.wear_count, locale);
  const source = useMemo(
    () =>
      thumbUrl === undefined
        ? null
        : { uri: thumbUrl, cacheKey: `${garment.id}:thumb:${String(garment.photo_version)}` },
    [thumbUrl, garment.id, garment.photo_version],
  );
  return (
    <View
      style={[styles.row, compact ? styles.rowCompact : null]}
      accessible
      accessibilityLabel={`${label}, ${wears}`}
      testID={`outfit-piece-${garment.id}`}
    >
      <View style={[styles.thumb, compact ? styles.thumbCompact : null]} testID={`outfit-thumb-${garment.id}`}>
        {source === null ? null : (
          <Image
            source={source}
            style={styles.thumbImage}
            cachePolicy="disk"
            contentFit="contain"
            transition={100}
            accessibilityIgnoresInvertColors
          />
        )}
      </View>
      <View style={styles.text}>
        <Text style={styles.label} numberOfLines={2}>
          {label}
        </Text>
        <Text style={styles.wears}>{wears}</Text>
      </View>
    </View>
  );
}

export function OutfitStack({
  garments,
  thumbUrls,
  compact = false,
}: {
  garments: Garment[];
  thumbUrls: Map<string, string>;
  compact?: boolean;
}): React.JSX.Element {
  const styles = useStyles();
  const ordered = useMemo(() => orderPieces(garments), [garments]);
  return (
    <View style={[styles.stack, compact ? styles.stackCompact : null]}>
      {ordered.map((garment) => (
        <PieceRow key={garment.id} garment={garment} thumbUrl={thumbUrls.get(garment.id)} compact={compact} />
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    stack: {
      gap: spacing.sm - 2,
    },
    stackCompact: {
      gap: spacing.xs,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: c.surface,
      borderRadius: 13,
      paddingVertical: 7,
      paddingHorizontal: 9,
    },
    rowCompact: {
      paddingVertical: 5,
    },
    thumb: {
      width: 44,
      height: 44,
      borderRadius: 10,
      overflow: 'hidden',
      backgroundColor: c.thumbFill,
      borderWidth: StyleSheet.hairlineWidth * 2,
      borderColor: c.hairline,
    },
    thumbCompact: {
      width: 36,
      height: 36,
    },
    thumbImage: {
      flex: 1,
    },
    text: {
      flex: 1,
      gap: 1,
    },
    label: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    wears: {
      color: c.muted,
      fontSize: fontSizes.caption,
    },
  }),
);
