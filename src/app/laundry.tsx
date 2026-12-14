// Laundry day: the garments in the laundry, a "Washed" switch each, and "All washed". Leaving the
// laundry for available resets a garment's wear count on the server (docs/database.md#laundry).
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Check } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { bulkOutcomeText } from '../closet/bulkOutcome';
import { useCloset } from '../closet/ClosetProvider';
import { updateGarments, type Garment } from '../closet/garmentRepository';
import { laundryGarments } from '../closet/laundry';
import { leaveToCloset } from '../closet/leaveToCloset';
import { pluralKey, useI18n } from '../i18n';
import { pieceLabel } from '../outfits/outfitDisplay';
import { announceForAccessibility } from '../ui/a11y';
import { ActionNotice } from '../ui/ActionNotice';
import { AnchoredCta } from '../ui/AnchoredCta';
import { BackChevron } from '../ui/BackChevron';
import { CtaBackdrop } from '../ui/CtaBackdrop';
import { ScreenTitle, useScreenContentInsets } from '../ui/Screen';
import { fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

const THUMB_SIZE = 40;

function LaundryRow({
  garment,
  thumbUri,
  washed,
  disabled,
  onChange,
}: {
  garment: Garment;
  thumbUri: string | undefined;
  washed: boolean;
  disabled: boolean;
  onChange: (washed: boolean) => void;
}): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const label = pieceLabel(garment, t);
  return (
    <View style={styles.row}>
      <View style={styles.thumb}>
        {thumbUri === undefined ? null : (
          <Image
            source={{ uri: thumbUri, cacheKey: `${garment.id}:thumb:${String(garment.photo_version)}` }}
            style={styles.thumbImage}
            contentFit="contain"
            accessibilityIgnoresInvertColors
          />
        )}
      </View>
      <Text style={styles.rowLabel}>{label}</Text>
      <Switch
        accessibilityLabel={t('laundry.washed.piece', { piece: label })}
        value={washed}
        disabled={disabled}
        trackColor={{ true: c.accent, false: c.track }}
        onValueChange={onChange}
      />
    </View>
  );
}

export default function LaundryScreen(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const insets = useScreenContentInsets('none');
  const { garments, thumbUrls, patchLocal, refresh } = useCloset();
  // What was in the laundry on arrival stays listed, so a switch can be turned back off.
  const [arrived] = useState(() => new Set(laundryGarments(garments).map((g) => g.id)));
  const rows = useMemo(
    () => garments.filter((g) => g.status !== 'donated' && (arrived.has(g.id) || g.status === 'laundry')),
    [garments, arrived],
  );
  const inLaundry = useMemo(() => rows.filter((g) => g.status === 'laundry').map((g) => g.id), [rows]);
  // The switch shows the asked-for state while its write runs; a failure puts it back.
  const [pending, setPending] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const report = useCallback((text: string) => {
    setNotice(text);
    announceForAccessibility(text);
  }, []);

  const toggle = useCallback(
    async (g: Garment, washed: boolean) => {
      setNotice(null);
      setPending((current) => new Map(current).set(g.id, washed));
      const status = washed ? 'available' : 'laundry';
      const result = await updateGarments([g.id], { status });
      setPending((current) => {
        const next = new Map(current);
        next.delete(g.id);
        return next;
      });
      if (result.done.length > 0) {
        patchLocal(result.done, { status });
        void refresh();
        announceForAccessibility(t(washed ? 'laundry.washed.done' : 'laundry.washed.undone', { piece: pieceLabel(g, t) }));
      } else {
        report(bulkOutcomeText('available', result, t).text);
      }
    },
    [patchLocal, refresh, report, t],
  );

  const allWashed = useCallback(async () => {
    setNotice(null);
    setBusy(true);
    const result = await updateGarments(inLaundry, { status: 'available' });
    setBusy(false);
    if (result.done.length > 0) {
      patchLocal(result.done, { status: 'available' });
      void refresh();
    }
    if (result.failed.length > 0) {
      report(bulkOutcomeText('available', result, t).text);
      return;
    }
    const count = result.done.length;
    announceForAccessibility(t(pluralKey('laundry.allDone', count), { count }));
    leaveToCloset();
  }, [inLaundry, patchLocal, refresh, report, t]);

  return (
    <LinearGradient colors={c.gradients.background} style={styles.fill}>
      <ScrollView style={styles.fill} contentContainerStyle={[styles.content, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <BackChevron label={t('laundry.back')} onPress={leaveToCloset} />
          <ScreenTitle title={t('laundry.title')} />
        </View>
        {rows.length === 0 ? (
          <Text style={styles.body}>{t('laundry.empty')}</Text>
        ) : (
          <>
            <Text style={styles.body}>{t('laundry.body')}</Text>
            <View style={styles.card}>
              {rows.map((g) => (
                <LaundryRow
                  key={g.id}
                  garment={g}
                  thumbUri={thumbUrls.get(g.id)}
                  washed={pending.get(g.id) ?? g.status !== 'laundry'}
                  disabled={busy || pending.has(g.id)}
                  onChange={(washed) => {
                    void toggle(g, washed);
                  }}
                />
              ))}
            </View>
          </>
        )}
      </ScrollView>
      <CtaBackdrop />
      <AnchoredCta
        chrome="none"
        {...(notice === null ? {} : { notice: <ActionNotice tone="error">{notice}</ActionNotice> })}
        primary={{
          label: t('laundry.allWashed'),
          tone: 'commit',
          icon: Check,
          disabled: inLaundry.length === 0 || busy || pending.size > 0,
          onPress: () => {
            void allWashed();
          },
        }}
      />
    </LinearGradient>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    fill: {
      flex: 1,
    },
    content: {
      paddingHorizontal: spacing.md,
      gap: spacing.sm + 2,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    body: {
      color: c.muted,
      fontSize: fontSizes.body,
    },
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: radii.card,
      paddingHorizontal: 14,
    },
    row: {
      minHeight: layout.minHitTarget + 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.divider,
    },
    thumb: {
      width: THUMB_SIZE,
      height: THUMB_SIZE,
      borderRadius: radii.cell,
      backgroundColor: c.thumbFill,
      overflow: 'hidden',
    },
    thumbImage: {
      width: '100%',
      height: '100%',
    },
    rowLabel: {
      flex: 1,
      color: c.ink,
      fontSize: fontSizes.body,
    },
  }),
);
