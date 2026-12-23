// The monthly and yearly recap, pushed from Stats and from Today's card (docs/app.md#the-recap).
import { useIsFocused } from 'expo-router';
import { Share2 } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { useCloset } from '../closet/ClosetProvider';
import { formatMonthDay } from '../closet/dayLabels';
import { leaveToCloset } from '../closet/leaveToCloset';
import { formatMoney } from '../closet/price';
import { formatWearCount, pluralKey, useI18n } from '../i18n';
import { localDate } from '../lib/localDate';
import { pieceLabel } from '../outfits/outfitDisplay';
import { ShareImageSheet } from '../outfits/ShareImageSheet';
import { addDays } from '../stats/periods';
import { QUIET_DAYS, recap, RECAP_MIN_DAYS, recapPeriod, type Recap, type RecapKind, type RecapPeriod } from '../stats/recap';
import { markRecapSeen } from '../stats/recapCardFlag';
import { RecapPhoto } from '../stats/RecapPhoto';
import { RecapShareCard } from '../stats/RecapShareCard';
import { periodName, recapPeriodLabel, recapSentences } from '../stats/recapText';
import { useWears } from '../stats/useWears';
import { announceForAccessibility } from '../ui/a11y';
import { ActionNotice } from '../ui/ActionNotice';
import { BackChevron } from '../ui/BackChevron';
import { KpiTile } from '../ui/charts/KpiTile';
import { ChipGroup } from '../ui/ChipGroup';
import { LinkText } from '../ui/LinkText';
import { Screen } from '../ui/Screen';
import { fonts, fontSizes, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

const KINDS: readonly RecapKind[] = ['lastMonth', 'thisMonth', 'year'];
const PHOTO_SIZE = 64;

function TopPieces({ top, thumbUrls }: { top: Recap['top']; thumbUrls: Map<string, string> }): React.JSX.Element {
  const styles = useStyles();
  const { t, locale } = useI18n();
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">
        {t('recap.top.title')}
      </Text>
      {top.map(({ garment, count }) => {
        const piece = pieceLabel(garment, t);
        return (
          <View key={garment.id} style={styles.piece} accessible accessibilityLabel={t('recap.top.piece', { count, piece })}>
            <RecapPhoto garment={garment} uri={thumbUrls.get(garment.id)} size={PHOTO_SIZE} />
            <View style={styles.pieceTexts}>
              <Text style={styles.pieceLabel}>{piece}</Text>
              <Text style={styles.muted}>{formatWearCount(count, locale)}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function RecapBody({
  data,
  period,
  thumbUrls,
}: {
  data: Recap;
  period: RecapPeriod;
  thumbUrls: Map<string, string>;
}): React.JSX.Element {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const sentences = recapSentences(data, period, t, locale);
  return (
    <>
      <Text style={styles.period} accessibilityRole="header">
        {recapPeriodLabel(period, t, locale)}
      </Text>
      <View accessible accessibilityLabel={t('recap.logged', { outfits: data.outfits, days: data.days })}>
        {/* Android would focus each tile again after the sentence. */}
        <View style={styles.figures} importantForAccessibility="no-hide-descendants">
          <KpiTile value={String(data.outfits)} label={t(pluralKey('stats.kpi.outfits', data.outfits))} />
          <KpiTile value={String(data.days)} label={t('recap.days')} />
        </View>
      </View>
      {data.top.length === 0 ? null : <TopPieces top={data.top} thumbUrls={thumbUrls} />}
      {sentences.length === 0 ? null : (
        <View style={styles.card}>
          {sentences.map(({ id, text }) => (
            <Text key={id} style={styles.sentence}>
              {text}
            </Text>
          ))}
        </View>
      )}
      {data.costs.length === 0 ? null : (
        <View style={styles.card}>
          {data.costs.map(({ currency, garment, costPerWear }) => (
            <Text key={currency} style={styles.sentence}>
              {t('recap.cost', {
                period: periodName(period, locale),
                piece: pieceLabel(garment, t),
                amount: formatMoney(costPerWear, currency, locale),
              })}
            </Text>
          ))}
          <Text style={styles.muted}>{t('recap.cost.note')}</Text>
        </View>
      )}
    </>
  );
}

export default function RecapScreen(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const { userId } = useAuth();
  const { garments, thumbUrls, status, refresh } = useCloset();
  const focused = useIsFocused();
  const today = localDate();
  const [kind, setKind] = useState<RecapKind>('lastMonth');
  const options = useMemo(
    () => KINDS.map((value) => ({ value, label: recapPeriodLabel(recapPeriod(value, today), t, locale) })),
    [today, t, locale],
  );
  const period = useMemo(() => recapPeriod(kind, today), [kind, today]);
  const { wears, from, offlineSince, failed, reload } = useWears(addDays(period.from, -QUIET_DAYS), period.to, {
    enabled: focused,
    record: 'none',
    neededFrom: period.from,
  });

  // Nothing is counted before a refresh: the closet may still be loading, or miss a change from another phone.
  const [closetChecked, setClosetChecked] = useState(false);
  useEffect(() => {
    void refresh().then(() => {
      setClosetChecked(true);
    });
  }, [refresh]);

  // A copy's last day may miss outfits logged after it was saved, so a finished period needs a later one.
  const complete = offlineSince === null || (period.soFar ? offlineSince >= addDays(today, -1) : offlineSince > period.to);
  const data = useMemo(
    () => (wears === null || !closetChecked ? null : recap(garments, wears, period, from)),
    [garments, wears, closetChecked, period, from],
  );
  const ready = data !== null && !failed && data.days >= RECAP_MIN_DAYS ? data : null;
  // Too few days in an old copy may be enough on the server: that's not a count to show.
  const unknown = failed || (data !== null && ready === null && !complete);
  // The image wouldn't carry the offline note, and half a month seen isn't last month's recap seen.
  const shareable = complete ? ready : null;
  const seenMonth = shareable !== null && period.kind === 'lastMonth' ? period.from.slice(0, 7) : null;
  useEffect(() => {
    if (userId !== null && seenMonth !== null) markRecapSeen(userId, seenMonth);
  }, [userId, seenMonth]);

  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState(false);
  const imageIds = useMemo(
    () => (shareable?.top ?? []).flatMap(({ garment }) => (thumbUrls.has(garment.id) ? [garment.id] : [])),
    [shareable, thumbUrls],
  );

  let body: React.ReactNode;
  if (unknown) {
    body = (
      <View style={styles.failed}>
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t('stats.error')}
        </Text>
        <LinkText
          role="button"
          onPress={() => {
            reload();
            void refresh();
          }}
          style={styles.retry}
        >
          {t('stats.retry')}
        </LinkText>
      </View>
    );
  } else if (data === null) {
    body = <ActivityIndicator color={c.accent} style={styles.loading} testID="recap-loading" />;
  } else if (ready === null) {
    body = (
      <View style={styles.card}>
        <Text style={styles.sentence}>{t('recap.notEnough', { period: recapPeriodLabel(period, t, locale), count: data.days, min: RECAP_MIN_DAYS })}</Text>
        {period.soFar ? <Text style={styles.sentence}>{t('recap.notEnough.soFar')}</Text> : null}
      </View>
    );
  } else {
    body = <RecapBody data={ready} period={period} thumbUrls={thumbUrls} />;
  }

  return (
    <Screen
      title={t('recap.title')}
      chrome="none"
      headerAccessory={<BackChevron label={t('recap.back')} onPress={leaveToCloset} />}
      {...(shareable === null
        ? {}
        : {
            cta: {
              primary: {
                label: t('share.action'),
                tone: 'commit',
                icon: Share2,
                onPress: () => {
                  setShared(false);
                  setSharing(true);
                },
              },
              ...(shared ? { notice: <ActionNotice tone="queued">{t('recap.shared')}</ActionNotice> } : {}),
            },
          })}
    >
      <ChipGroup
        options={options}
        selected={[kind]}
        multiple={false}
        tone="accent"
        accessibilityLabel={t('stats.period')}
        onChange={([next]) => {
          // Tapping the selected period would clear a single-select ChipGroup: keep it.
          if (next === undefined) return;
          setKind(next);
          setShared(false);
        }}
      />
      {data === null || unknown ? null : offlineSince !== null ? (
        <Text style={styles.muted}>{t('recap.offline', { date: formatMonthDay(locale, offlineSince) })}</Text>
      ) : status === 'offline' ? (
        <Text style={styles.muted}>{t('recap.closetStale')}</Text>
      ) : null}
      {body}
      {ready !== null && !complete ? <Text style={styles.muted}>{t('recap.offline.noShare')}</Text> : null}
      {shareable === null ? null : (
        <ShareImageSheet
          visible={sharing}
          title={t('recap.share.title')}
          imageIds={imageIds}
          card={(onImageSettled) => (
            <RecapShareCard period={period} recap={shareable} thumbUrls={thumbUrls} onImageSettled={onImageSettled} />
          )}
          onClose={() => {
            setSharing(false);
          }}
          onShared={() => {
            setShared(true);
            announceForAccessibility(t('recap.shared'));
          }}
        />
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    period: {
      marginTop: spacing.xs,
      color: c.ink,
      fontSize: fontSizes.headline,
      ...fonts.display,
    },
    figures: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm - 2,
    },
    card: {
      gap: spacing.sm,
      padding: spacing.sm + 4,
      borderRadius: radii.cell + 4,
      borderWidth: 1,
      borderColor: c.surface,
      backgroundColor: c.glass[85],
      boxShadow: c.shadows.card,
    },
    cardTitle: {
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    piece: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 4,
    },
    pieceTexts: {
      flex: 1,
      gap: 2,
    },
    pieceLabel: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    sentence: {
      color: c.ink,
      fontSize: fontSizes.body,
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    failed: {
      alignItems: 'flex-start',
    },
    error: {
      color: c.error,
      fontSize: fontSizes.body,
    },
    retry: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    loading: {
      paddingVertical: spacing.lg,
    },
  }),
);
