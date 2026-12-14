// The image an outfit is shared as: the pieces' thumbnails (cut out, or as saved) stacked as a look on a light
// background, the score when known, and a small "Dressing Room" footer.
import { Image } from 'expo-image';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Garment } from '../closet/garmentRepository';
import { useI18n } from '../i18n';
import { fonts, fontSizes, radii, spacing } from '../ui/theme';
import { LightOnly, makeStyles } from '../ui/useTheme';
import { orderPieces } from './outfitDisplay';

const CARD_WIDTH = 300;
// Three pieces or fewer get larger thumbnails; a fuller outfit still fits on one phone screen.
const LARGE_PIECE = 120;
const SMALL_PIECE = 84;
const LARGE_UP_TO = 3;

type ShareCardProps = {
  garments: readonly Garment[];
  thumbUrls: Map<string, string>;
  score: number | null;
  /** Called once per thumbnail as it loads or fails, so the capture waits for real pixels. */
  onImageSettled: (garmentId: string) => void;
};

/** A picture, so it keeps the light palette whatever the phone's scheme. */
export function ShareCard(props: ShareCardProps): React.JSX.Element {
  return (
    <LightOnly>
      <Card {...props} />
    </LightOnly>
  );
}

function Card({ garments, thumbUrls, score, onImageSettled }: ShareCardProps): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const ordered = useMemo(() => orderPieces(garments), [garments]);
  const size = ordered.length <= LARGE_UP_TO ? LARGE_PIECE : SMALL_PIECE;
  return (
    <View style={styles.card} testID="share-card">
      {score === null ? null : (
        <View style={styles.score}>
          <Text style={styles.scoreValue}>{String(score)}</Text>
          <Text style={styles.scoreLabel}>{t('share.score')}</Text>
        </View>
      )}
      <View style={styles.look}>
        {ordered.map((garment) => {
          const uri = thumbUrls.get(garment.id);
          return (
            <View key={garment.id} style={{ width: size, height: size }} testID={`share-piece-${garment.id}`}>
              {uri === undefined ? null : (
                <Image
                  source={{ uri, cacheKey: `${garment.id}:thumb:${String(garment.photo_version)}` }}
                  style={styles.image}
                  cachePolicy="disk"
                  contentFit="contain"
                  accessibilityIgnoresInvertColors
                  testID={`share-image-${garment.id}`}
                  onLoad={() => {
                    onImageSettled(garment.id);
                  }}
                  onError={() => {
                    onImageSettled(garment.id);
                  }}
                />
              )}
            </View>
          );
        })}
      </View>
      <Text style={styles.footer}>Dressing Room</Text>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    card: {
      width: CARD_WIDTH,
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.md,
      borderRadius: radii.card,
      backgroundColor: c.thumbFill,
    },
    score: {
      alignSelf: 'flex-end',
      alignItems: 'center',
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs,
      borderRadius: radii.cell,
      backgroundColor: c.surface,
    },
    scoreValue: {
      color: c.accentText,
      fontSize: fontSizes.headline,
      ...fonts.display,
    },
    scoreLabel: {
      color: c.muted,
      fontSize: fontSizes.micro,
      fontWeight: '600',
    },
    look: {
      alignItems: 'center',
      gap: spacing.xs,
    },
    image: {
      flex: 1,
    },
    footer: {
      color: c.muted,
      fontSize: fontSizes.caption,
      ...fonts.heading,
      letterSpacing: 0.5,
    },
  }),
);
