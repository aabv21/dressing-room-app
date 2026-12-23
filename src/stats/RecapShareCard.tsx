// The recap as an image: the screen's figures, pieces and sentences, without its money line
// (docs/app.md#the-recap). Square corners: a chat can turn transparent ones black.
import { StyleSheet, Text, View } from 'react-native';

import { formatWearCount, pluralKey, useI18n } from '../i18n';
import { pieceLabel } from '../outfits/outfitDisplay';
import { fonts, fontSizes, radii, spacing } from '../ui/theme';
import { LightOnly, makeStyles } from '../ui/useTheme';
import type { Recap, RecapPeriod } from './recap';
import { RecapPhoto } from './RecapPhoto';
import { recapPeriodLabel, recapSentences } from './recapText';

// Fits the sheet on a 360 pt phone.
const CARD_WIDTH = 320;
/** A piece's square by how many there are: they share the card's width. */
const photoSize = (pieces: number): number => (pieces === 1 ? 140 : pieces === 2 ? 120 : 88);

/** Other people read the image on their own phones, so this phone's text size doesn't change it. */
function CardText({ style, children }: { style: React.ComponentProps<typeof Text>['style']; children: string }): React.JSX.Element {
  return (
    <Text style={style} allowFontScaling={false}>
      {children}
    </Text>
  );
}

function Figure({ value, label }: { value: number; label: string }): React.JSX.Element {
  const styles = useStyles();
  return (
    <View style={styles.figure}>
      <CardText style={styles.figureValue}>{String(value)}</CardText>
      <CardText style={styles.figureLabel}>{label}</CardText>
    </View>
  );
}

type RecapShareCardProps = {
  period: RecapPeriod;
  recap: Recap;
  thumbUrls: Map<string, string>;
  /** Called once per thumbnail as it loads or fails, so the capture waits for real pixels. */
  onImageSettled: (garmentId: string) => void;
};

/** A picture, so it keeps the light palette whatever the phone's scheme. */
export function RecapShareCard(props: RecapShareCardProps): React.JSX.Element {
  return (
    <LightOnly>
      <Card {...props} />
    </LightOnly>
  );
}

function Card({ period, recap, thumbUrls, onImageSettled }: RecapShareCardProps): React.JSX.Element {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const { outfits, days } = recap;
  const label = recapPeriodLabel(period, t, locale);
  const sentences = recapSentences(recap, period, t, locale);
  const pieces = recap.top.map(({ garment, count }) => ({ garment, count, label: pieceLabel(garment, t) }));
  const spoken = [
    `Dressing Room, ${label}.`,
    t('recap.logged', { outfits, days }),
    ...pieces.map(({ count, label: piece }) => t('recap.top.piece', { count, piece })),
    ...sentences.map(({ text }) => text),
  ].join(' ');
  return (
    <View style={styles.card} accessible accessibilityRole="image" accessibilityLabel={spoken} testID="recap-card">
      <View>
        <CardText style={styles.brand}>Dressing Room</CardText>
        <CardText style={styles.period}>{label}</CardText>
      </View>
      <View style={styles.row}>
        <Figure value={outfits} label={t(pluralKey('stats.kpi.outfits', outfits))} />
        <Figure value={days} label={t('recap.days')} />
      </View>
      {pieces.length === 0 ? null : (
        <View style={styles.top}>
          <CardText style={styles.heading}>{t('recap.top.title')}</CardText>
          <View style={styles.row}>
            {pieces.map(({ garment, count, label: piece }) => (
              <View key={garment.id} style={styles.piece} testID={`recap-piece-${garment.id}`}>
                <RecapPhoto garment={garment} uri={thumbUrls.get(garment.id)} size={photoSize(pieces.length)} onSettled={onImageSettled} />
                <CardText style={styles.pieceLabel}>{piece}</CardText>
                <CardText style={styles.pieceWears}>{formatWearCount(count, locale)}</CardText>
              </View>
            ))}
          </View>
        </View>
      )}
      {sentences.map(({ id, text }) => (
        <CardText key={id} style={styles.sentence}>
          {text}
        </CardText>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    card: {
      width: CARD_WIDTH,
      gap: spacing.sm + 4,
      padding: spacing.md,
      backgroundColor: c.tint,
    },
    brand: {
      color: c.accentText,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    period: {
      color: c.ink,
      fontSize: fontSizes.headline,
      ...fonts.display,
    },
    row: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    figure: {
      flex: 1,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: spacing.sm,
      borderRadius: radii.cell,
      backgroundColor: c.surface,
    },
    figureValue: {
      color: c.ink,
      fontSize: fontSizes.display,
      ...fonts.display,
    },
    figureLabel: {
      color: c.inkSoft,
      fontSize: fontSizes.bodySmall,
      fontWeight: '600',
    },
    top: {
      gap: spacing.sm,
    },
    heading: {
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    piece: {
      flex: 1,
      alignItems: 'center',
      gap: 2,
    },
    pieceLabel: {
      marginTop: 2,
      color: c.ink,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
      textAlign: 'center',
    },
    pieceWears: {
      color: c.inkSoft,
      fontSize: fontSizes.bodySmall,
      textAlign: 'center',
    },
    sentence: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
  }),
);
