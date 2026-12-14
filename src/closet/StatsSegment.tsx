// The Closet tab's Stats segment, computed on the device from the closet and the wear history; no AI cost.
import { Image } from 'expo-image';
import { router, useIsFocused } from 'expo-router';
import { CalendarHeart, ChevronRight, RotateCw } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { ChallengeKpi } from '../challenges/ChallengeKpi';
import { formatWearCount, pluralKey, useI18n } from '../i18n';
import type { RequestError } from '../lib/requestResult';
import { localDate } from '../lib/localDate';
import { pieceLabel } from '../outfits/outfitDisplay';
import { useUndoWindowMs } from '../outfits/useWearLog';
import { addDays, daysBetween, periodRange, STATS_HISTORY_DAYS, type Period } from '../stats/periods';
import {
  colorShares,
  costPerWearByCurrency,
  kpis,
  mostWorn,
  slotBalance,
  unusedSixMonths,
  type CurrencyValue,
} from '../stats/statsModel';
import { useWears } from '../stats/useWears';
import type { WearWithItems } from '../stats/wearsRepository';
import { announceForAccessibility } from '../ui/a11y';
import { UndoNotice } from '../ui/ActionNotice';
import { HorizontalBars } from '../ui/charts/HorizontalBars';
import { KpiTile } from '../ui/charts/KpiTile';
import { ProportionBar } from '../ui/charts/ProportionBar';
import { ChipGroup } from '../ui/ChipGroup';
import { useLargeText } from '../ui/layout';
import { MiniButton } from '../ui/MiniButton';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import type { GarmentColor } from './catalog';
import { useCloset } from './ClosetProvider';
import { formatMonthDay } from './dayLabels';
import { COUNTED_COLORS, donatedGarments, donatedLocally, isActive, isSold, type ColorFilter } from './closetSelectors';
import { deleteGarment, updateGarment, type Garment } from './garmentRepository';
import { formatMoney } from './price';

const PERIODS: readonly Period[] = ['week', 'month', 'sixMonths'];
// Room for "100 wears" / "100 usos" at the bars' 12 pt.
const WEARS_VALUE_WIDTH = 62;
const BALANCE_VALUE_WIDTH = 28;
const THUMB_SIZE = 30;
// ChipGroup's chips are 36 pt tall with hitSlop up to the 44 pt minimum.
const CHIP_SLOP = (layout.minHitTarget - 36) / 2;

type Translate = ReturnType<typeof useI18n>['t'];

function relativeDay(day: string, today: string, t: Translate): string {
  const days = daysBetween(day, today);
  if (days <= 0) return t('stats.relative.today');
  if (days === 1) return t('stats.relative.yesterday');
  return t('stats.relative.daysAgo', { count: days });
}

/** The newest local day each garment was worn on, from a newest-first wear list. */
function lastWornDays(wears: readonly WearWithItems[]): Map<string, string> {
  const last = new Map<string, string>();
  for (const wear of wears) {
    for (const id of wear.garmentIds) {
      const known = last.get(id);
      if (known === undefined || wear.wornOn > known) {
        last.set(id, wear.wornOn);
      }
    }
  }
  return last;
}

/** Whether lucky-list can use a pin on this garment: it only draws available, categorized pieces. */
function canPin(g: Garment): boolean {
  return g.status === 'available' && g.category !== null;
}

/** The counted colors of the active closet that aren't among `shown` ("Other"'s filter). */
function otherColors(garments: readonly Garment[], shown: ReadonlySet<string>): GarmentColor[] {
  const rest = new Set<GarmentColor>();
  for (const g of garments) {
    if (!isActive(g)) continue;
    for (const color of g.colors.slice(0, COUNTED_COLORS)) {
      if (!shown.has(color)) rest.add(color);
    }
  }
  return [...rest];
}

function Card({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle} accessibilityRole="header">
          {title}
        </Text>
        {aside === undefined ? null : <Text style={styles.cardAside}>{aside}</Text>}
      </View>
      {children}
    </View>
  );
}

function GarmentLink({ garmentId, text }: { garmentId: string; text: string }): React.JSX.Element {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={text}
      onPress={() => {
        router.push(`/garment/${garmentId}`);
      }}
      style={styles.costRow}
    >
      <Text style={styles.costText}>{text}</Text>
    </Pressable>
  );
}

/** One currency's best value and forgotten piece; the code heads it only when there are several. */
function CurrencyBlock({ value, labeled }: { value: CurrencyValue; labeled: boolean }): React.JSX.Element {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const { best, forgotten, currency } = value;
  return (
    <View style={styles.costBlock}>
      {labeled ? <Text style={styles.costCurrency}>{currency}</Text> : null}
      {best === null ? null : (
        <GarmentLink
          garmentId={best.garment.id}
          text={t('stats.cost.best', {
            piece: pieceLabel(best.garment, t),
            amount: formatMoney(best.costPerWear, currency, locale),
          })}
        />
      )}
      {forgotten === null ? null : (
        <GarmentLink
          garmentId={forgotten.garment.id}
          text={t('stats.cost.forgotten', {
            piece: pieceLabel(forgotten.garment, t),
            amount: formatMoney(forgotten.price, currency, locale),
          })}
        />
      )}
    </View>
  );
}

/** A garment's thumbnail and label with its small buttons (`kind` names the testIDs). */
function PieceRow({
  garment,
  thumbUri,
  kind,
  children,
}: {
  garment: Garment;
  thumbUri: string | undefined;
  kind: 'unused' | 'donated';
  children: React.ReactNode;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  // The buttons always go under the label: beside it, three of them leave it no width on a 360 pt phone.
  const largeText = useLargeText();
  const head = (
    <View style={styles.unusedHead}>
      <View style={styles.thumb}>
        {thumbUri === undefined ? null : (
          <Image
            source={{ uri: thumbUri, cacheKey: `${garment.id}:thumb:${String(garment.photo_version)}` }}
            style={styles.thumbImage}
            contentFit="cover"
            accessibilityIgnoresInvertColors
          />
        )}
      </View>
      <Text style={styles.unusedLabel} {...(largeText ? {} : { numberOfLines: 1 })}>
        {pieceLabel(garment, t)}
      </Text>
    </View>
  );
  return (
    <View style={styles.unusedRow} testID={`${kind}-row-${garment.id}`}>
      {head}
      <View style={styles.minis} testID={`${kind}-minis-${garment.id}`}>
        {children}
      </View>
    </View>
  );
}

function UnusedRow({
  garment,
  thumbUri,
  pinned,
  busy,
  onWear,
  onDonate,
}: {
  garment: Garment;
  thumbUri: string | undefined;
  pinned: boolean;
  busy: boolean;
  onWear: (g: Garment) => void;
  onDonate: (g: Garment) => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const label = pieceLabel(garment, t);
  const away = garment.status === 'laundry' || garment.status === 'lent' ? garment.status : null;
  return (
    <PieceRow garment={garment} thumbUri={thumbUri} kind="unused">
      {/* "Wear it" only where lucky-list will use the pin; a laundry or lent piece shows why not. */}
      {!canPin(garment) ? (
        away === null ? null : (
          <Text style={styles.statusNote}>{t(`garment.status.${away}`)}</Text>
        )
      ) : pinned ? (
        <Text style={styles.pinned}>{t('stats.unused.pinned')}</Text>
      ) : (
        <MiniButton
          label={t('stats.unused.wear')}
          piece={label}
          busy={busy}
          onPress={() => {
            onWear(garment);
          }}
        />
      )}
      <MiniButton
        label={t('stats.unused.donate')}
        piece={label}
        busy={busy}
        onPress={() => {
          onDonate(garment);
        }}
      />
      <MiniButton
        label={t('stats.unused.sell')}
        piece={label}
        busy={busy}
        onPress={() => {
          router.push(`/sell/${garment.id}`);
        }}
      />
    </PieceRow>
  );
}

function DonatedRow({
  garment,
  thumbUri,
  busy,
  onRestore,
  onDelete,
}: {
  garment: Garment;
  thumbUri: string | undefined;
  busy: boolean;
  onRestore: (g: Garment) => void;
  onDelete: (g: Garment) => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const label = pieceLabel(garment, t);
  return (
    <PieceRow garment={garment} thumbUri={thumbUri} kind="donated">
      {isSold(garment) ? <Text style={styles.statusNote}>{t('stats.donated.soldTag')}</Text> : null}
      <MiniButton
        label={t('stats.donated.restore')}
        piece={label}
        busy={busy}
        onPress={() => {
          onRestore(garment);
        }}
      />
      <MiniButton
        label={t('stats.donated.delete')}
        piece={label}
        busy={busy}
        onPress={() => {
          onDelete(garment);
        }}
      />
    </PieceRow>
  );
}

/** A color tap hands `onColorSelect` the colors to filter Items by ("Other": every color not shown). */
export function StatsSegment({ onColorSelect }: { onColorSelect: (filter: ColorFilter) => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const { garments, thumbUrls, replaceLocal, removeLocal } = useCloset();
  const { userId } = useAuth();
  const focused = useIsFocused();
  const [period, setPeriod] = useState<Period>('month');
  // Fetched on focus: a year back covers every period's range and the challenge's look-back, so a
  // period switch only re-derives from the same history. Offline, the stored year shows.
  const rangeEnd = localDate();
  const {
    today: historyDay,
    wears: history,
    offlineSince,
    failed: loadFailed,
    reload,
  } = useWears(addDays(rangeEnd, -STATS_HISTORY_DAYS), rangeEnd, { enabled: focused, record: 'replace' });
  // A pin tapped past midnight moves "today" forward before the next focus refetches.
  const [tapDay, setToday] = useState<string | null>(null);
  const today = tapDay !== null && tapDay > historyDay ? tapDay : historyDay;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<RequestError | null>(null);

  const periodOptions = useMemo(
    () => PERIODS.map((value) => ({ value, label: t(`stats.period.${value}`) })),
    [t],
  );

  const kpi = useMemo(
    () => (history === null ? null : kpis(garments, history, period, today)),
    [garments, history, period, today],
  );

  // Most worn counts only the period's wears (kpis scopes its own).
  const top = useMemo(() => {
    if (history === null) return [];
    const { from, to } = periodRange(period, today);
    return mostWorn(
      garments,
      history.filter((w) => w.wornOn >= from && w.wornOn <= to),
    );
  }, [garments, history, period, today]);
  const lastWorn = useMemo(() => lastWornDays(history ?? []), [history]);

  const barRows = useMemo(
    () =>
      top.map(({ garment, count }) => ({
        id: garment.id,
        label: pieceLabel(garment, t),
        value: count,
        valueLabel: formatWearCount(count, locale),
      })),
    [top, t, locale],
  );
  const selected = top.find((entry) => entry.garment.id === selectedId);
  const selectedLast = selected === undefined ? undefined : lastWorn.get(selected.garment.id);
  const detail =
    selected === undefined || selectedLast === undefined
      ? undefined
      : t('stats.mostWorn.detail', {
          wears: formatWearCount(selected.count, locale),
          relative: relativeDay(selectedLast, today, t),
        });

  const onBarSelect = useCallback(
    (id: string) => {
      if (id === selectedId) {
        router.push(`/garment/${id}`);
        return;
      }
      setSelectedId(id);
    },
    [selectedId],
  );

  const shares = useMemo(() => colorShares(garments), [garments]);
  const segments = useMemo(
    () =>
      shares.map((share) => ({
        id: share.color,
        label: share.color === 'other' ? t('stats.colors.other') : t(`garment.color.${share.color}`),
        pct: share.pct,
        hex: share.hex,
      })),
    [shares, t],
  );
  const onColor = useCallback(
    (id: string) => {
      const share = shares.find((entry) => entry.color === id);
      if (share === undefined) return;
      if (share.color === 'other') {
        onColorSelect({ id: 'other', colors: otherColors(garments, new Set(shares.map((entry) => entry.color))) });
      } else {
        onColorSelect({ id: share.color, colors: [share.color] });
      }
    },
    [shares, garments, onColorSelect],
  );

  const balance = useMemo(() => slotBalance(garments), [garments]);
  const balanceRows = useMemo(
    () =>
      (
        [
          ['top', balance.top],
          ['bottom', balance.bottom],
          ['shoes', balance.shoes],
          ['outerwear', balance.outerwear],
        ] as const
      ).map(([slot, count]) => ({
        id: slot,
        label: t(`stats.balance.${slot}`),
        value: count,
        valueLabel: String(count),
      })),
    [balance, t],
  );

  const costGroups = useMemo(() => costPerWearByCurrency(garments), [garments]);

  const tomorrow = addDays(today, 1);
  const unused = useMemo(() => unusedSixMonths(garments, today), [garments, today]);

  // A save commits onto the newest copy of the garment, not the row tapped before the request:
  // a refresh or another edit may have landed while it was in flight.
  const garmentsRef = useRef(garments);
  useEffect(() => {
    garmentsRef.current = garments;
  }, [garments]);
  const latest = useCallback((g: Garment) => garmentsRef.current.find((entry) => entry.id === g.id) ?? g, []);

  const pin = useCallback(
    async (g: Garment) => {
      // "Tomorrow" as of the tap: the screen may have stayed open past midnight.
      const day = localDate();
      setToday(day);
      const target = addDays(day, 1);
      setSaving(true);
      setSaveError(null);
      const result = await updateGarment(g.id, { pinned_on: target });
      setSaving(false);
      if (result.ok) {
        replaceLocal({ ...latest(g), pinned_on: target });
      } else {
        setSaveError(result.error);
      }
    },
    [latest, replaceLocal],
  );

  // The last donation, which Undo takes back to the status it had for the app's undo window.
  const [donatedUndo, setDonatedUndo] = useState<{ garment: Garment; previous: Garment['status'] } | null>(null);
  const undoWindow = useUndoWindowMs();
  useEffect(() => {
    if (donatedUndo === null) return undefined;
    const timer = setTimeout(() => {
      setDonatedUndo(null);
    }, undoWindow);
    return () => {
      clearTimeout(timer);
    };
  }, [donatedUndo, undoWindow]);
  const [donatedError, setDonatedError] = useState<{ action: 'save' | 'delete'; error: RequestError } | null>(null);

  const donate = useCallback(
    async (g: Garment) => {
      const previous = latest(g).status;
      setSaving(true);
      setSaveError(null);
      setDonatedError(null);
      const result = await updateGarment(g.id, { status: 'donated' });
      setSaving(false);
      if (result.ok) {
        replaceLocal({ ...latest(g), ...donatedLocally() });
        setDonatedUndo({ garment: g, previous });
        announceForAccessibility(t('stats.donated.done', { piece: pieceLabel(g, t) }));
      } else {
        setSaveError(result.error);
      }
    },
    [latest, replaceLocal, t],
  );

  /** Undo (back to `status`) and Restore (`available`) share the write; both leave Donated. */
  const setStatus = useCallback(
    async (g: Garment, status: Garment['status'], announcement: string): Promise<boolean> => {
      setDonatedUndo((current) => (current?.garment.id === g.id ? null : current));
      setSaving(true);
      setDonatedError(null);
      const result = await updateGarment(g.id, { status });
      setSaving(false);
      if (result.ok) {
        // Leaving Donated clears `sold` and `left_at` in the database too (`garments_clear_sold`, `garments_track_left_at`).
        replaceLocal({ ...latest(g), status, sold: false, left_at: null });
        announceForAccessibility(announcement);
        return true;
      }
      setDonatedError({ action: 'save', error: result.error });
      announceForAccessibility(t(`closet.error.${result.error}`));
      return false;
    },
    [latest, replaceLocal, t],
  );
  const undoDonate = useCallback(async () => {
    const target = donatedUndo;
    if (target === null) return;
    // A fresh object restarts the window, so the retry keeps the status the garment had.
    if (!(await setStatus(target.garment, target.previous, t('stats.donated.undone')))) setDonatedUndo({ ...target });
  }, [donatedUndo, setStatus, t]);
  const restore = useCallback(
    (g: Garment) => {
      void setStatus(g, 'available', t('stats.donated.restored', { piece: pieceLabel(g, t) }));
    },
    [setStatus, t],
  );

  const removeForGood = useCallback(
    async (g: Garment) => {
      if (userId === null) return;
      setSaving(true);
      setDonatedError(null);
      // The shared delete path: photos first, then the row.
      const result = await deleteGarment(userId, g.id);
      setSaving(false);
      if (result.ok) {
        removeLocal(g.id);
      } else {
        setDonatedError({ action: 'delete', error: result.error });
        announceForAccessibility(t(`garment.deleteError.${result.error}`));
      }
    },
    [userId, removeLocal, t],
  );
  const confirmDelete = useCallback(
    (g: Garment) => {
      Alert.alert(t('garment.delete.title'), t('garment.delete.message'), [
        { text: t('garment.delete.cancel'), style: 'cancel' },
        {
          text: t('garment.delete.confirm'),
          style: 'destructive',
          onPress: () => {
            void removeForGood(g);
          },
        },
      ]);
    },
    [t, removeForGood],
  );
  const donated = useMemo(() => donatedGarments(garments), [garments]);

  const confirmDonate = useCallback(
    (g: Garment) => {
      Alert.alert(t('stats.unused.donateTitle'), t('stats.unused.donateMessage'), [
        { text: t('stats.unused.cancel'), style: 'cancel' },
        {
          text: t('stats.unused.donate'),
          style: 'destructive',
          onPress: () => {
            void donate(g);
          },
        },
      ]);
    },
    [t, donate],
  );

  const onWear = useCallback(
    (g: Garment) => {
      void pin(g);
    },
    [pin],
  );

  const insightText =
    balance.insight === null
      ? null
      : t(`stats.balance.insight.${balance.insight.slot}`, { from: balance.insight.from, to: balance.insight.to });

  return (
    <View style={styles.body}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipRow}
        contentContainerStyle={styles.chipRowContent}
      >
        <ChipGroup
          options={periodOptions}
          selected={[period]}
          multiple={false}
          tone="accent"
          wrap={false}
          accessibilityLabel={t('stats.period')}
          onChange={(next) => {
            // Tapping the selected period would clear a single-select ChipGroup: keep it.
            const picked = next[0];
            if (picked !== undefined) {
              setPeriod(picked);
              setSelectedId(null);
            }
          }}
        />
      </ScrollView>

      {loadFailed ? (
        <View style={styles.failed}>
          <Text style={styles.error}>{t('stats.error')}</Text>
          <Pressable accessibilityRole="button" onPress={reload} style={styles.retry}>
            <RotateCw size={14} color={c.accentText} />
            <Text style={styles.retryLabel}>{t('stats.retry')}</Text>
          </Pressable>
        </View>
      ) : null}
      {offlineSince === null ? null : (
        <Text style={styles.offline}>{t('stats.offline', { date: formatMonthDay(locale, offlineSince) })}</Text>
      )}

      {kpi === null ? (
        loadFailed ? null : (
          <ActivityIndicator color={c.accent} style={styles.loading} />
        )
      ) : (
        <>
          <View style={styles.kpis}>
            <KpiTile value={`${String(kpi.wornPct)}%`} label={t(`stats.kpi.worn.${period}`)} />
            <KpiTile value={String(kpi.outfits)} label={t(pluralKey('stats.kpi.outfits', kpi.outfits))} />
            <KpiTile value={kpi.avgScore === null ? '—' : `${String(kpi.avgScore)}%`} label={t('stats.kpi.score')} />
            <ChallengeKpi enabled={focused} garments={garments} wears={history ?? []} today={today} />
          </View>

          <Card title={t('stats.mostWorn.title')}>
            {barRows.length === 0 ? (
              <Text style={styles.muted}>{t('stats.mostWorn.empty')}</Text>
            ) : (
              <>
                <HorizontalBars
                  rows={barRows}
                  selectedId={selectedId}
                  onSelect={onBarSelect}
                  valueWidth={WEARS_VALUE_WIDTH}
                  {...(detail === undefined ? {} : { detail })}
                />
                <Text style={styles.muted}>{t(`stats.mostWorn.caption.${period}`)}</Text>
              </>
            )}
          </Card>
        </>
      )}

      <Pressable
        accessibilityRole="link"
        accessibilityLabel={t('recap.entry')}
        onPress={() => {
          router.push('/recap');
        }}
        style={styles.recap}
      >
        <CalendarHeart size={18} color={c.accentText} />
        <Text style={styles.recapLabel}>{t('recap.entry')}</Text>
        <ChevronRight size={18} color={c.accentText} />
      </Pressable>

      {segments.length === 0 ? null : (
        <Card title={t('stats.colors.title')} aside={t('stats.colors.hint')}>
          <ProportionBar segments={segments} onSelect={onColor} />
        </Card>
      )}

      <Card title={t('stats.balance.title')}>
        <HorizontalBars rows={balanceRows} valueWidth={BALANCE_VALUE_WIDTH} />
        {insightText === null ? null : (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${t('stats.balance.tip')} ${insightText} ${t('stats.balance.forYou')}`}
            onPress={() => {
              router.push('/for-you');
            }}
            style={styles.insight}
          >
            <Text style={styles.insightText}>
              <Text style={styles.bold}>{t('stats.balance.tip')}</Text> {insightText}{' '}
              <Text style={styles.link}>{t('stats.balance.forYou')}</Text>
            </Text>
          </Pressable>
        )}
      </Card>

      {costGroups.length === 0 ? null : (
        <Card title={t('stats.cost.title')}>
          {costGroups.map((value) => (
            <CurrencyBlock key={value.currency} value={value} labeled={costGroups.length > 1} />
          ))}
        </Card>
      )}

      {unused.length === 0 ? null : (
        <Card title={t('stats.unused.title')} aside={String(unused.length)}>
          {unused.map((g) => (
            <UnusedRow
              key={g.id}
              garment={g}
              thumbUri={thumbUrls.get(g.id)}
              pinned={g.pinned_on === tomorrow}
              busy={saving}
              onWear={onWear}
              onDonate={confirmDonate}
            />
          ))}
          {saveError === null ? null : <Text style={styles.error}>{t(`closet.error.${saveError}`)}</Text>}
        </Card>
      )}

      {donatedUndo === null ? null : (
        <View style={styles.undoRow}>
          <Text style={styles.undoText} accessibilityLiveRegion="polite">
            {t('stats.donated.done', { piece: pieceLabel(donatedUndo.garment, t) })}
          </Text>
          <UndoNotice
            label={t('outfit.undo')}
            hint={t('stats.donated.undoHint')}
            onPress={() => {
              void undoDonate();
            }}
          />
        </View>
      )}

      {donated.length === 0 ? null : (
        <View testID="donated-card">
          <Card title={t(donated.some(isSold) ? 'stats.donated.titleWithSold' : 'stats.donated.title')} aside={String(donated.length)}>
            {donated.map((g) => (
              <DonatedRow
                key={g.id}
                garment={g}
                thumbUri={thumbUrls.get(g.id)}
                busy={saving}
                onRestore={restore}
                onDelete={confirmDelete}
              />
            ))}
            {donatedError === null ? null : (
              <Text style={styles.error} accessibilityRole="alert">
                {donatedError.action === 'delete'
                  ? t(`garment.deleteError.${donatedError.error}`)
                  : t(`closet.error.${donatedError.error}`)}
              </Text>
            )}
          </Card>
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    body: {
      gap: spacing.sm + 2,
    },
    chipRow: {
      marginHorizontal: -spacing.md,
      marginVertical: -CHIP_SLOP,
    },
    chipRowContent: {
      paddingHorizontal: spacing.md,
      paddingVertical: CHIP_SLOP,
    },
    loading: {
      paddingVertical: spacing.lg,
    },
    kpis: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm - 2,
    },
    card: {
      backgroundColor: c.glass[85],
      borderWidth: 1,
      borderColor: c.surface,
      borderRadius: radii.cell + 4,
      padding: spacing.sm + 4,
      gap: spacing.sm,
      boxShadow: c.shadows.card,
    },
    // Wraps the aside under the title when a large text size leaves no room for both.
    cardHeader: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      columnGap: spacing.sm,
    },
    cardTitle: {
      flexShrink: 1,
      fontSize: fontSizes.body,
      ...fonts.heading,
      color: c.ink,
    },
    cardAside: {
      fontSize: fontSizes.caption,
      fontWeight: '600',
      color: c.muted,
    },
    muted: {
      fontSize: fontSizes.caption,
      color: c.muted,
    },
    error: {
      fontSize: fontSizes.bodySmall,
      color: c.error,
    },
    failed: {
      alignItems: 'flex-start',
      gap: spacing.xs,
    },
    retry: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      minHeight: layout.minHitTarget,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    retryLabel: {
      fontSize: fontSizes.body,
      fontWeight: '700',
      color: c.accentText,
    },
    offline: {
      fontSize: fontSizes.bodySmall,
      color: c.muted,
    },
    recap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.minHitTarget,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: spacing.sm,
      borderRadius: radii.cell + 4,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
    },
    recapLabel: {
      flex: 1,
      fontSize: fontSizes.body,
      fontWeight: '700',
      color: c.accentText,
    },
    insight: {
      minHeight: layout.minHitTarget,
      justifyContent: 'center',
      backgroundColor: c.tint,
      borderWidth: 1,
      borderColor: c.tintBorder,
      borderRadius: radii.cell,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.sm,
    },
    insightText: {
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
      color: c.ink,
    },
    bold: {
      fontWeight: '800',
    },
    link: {
      fontWeight: '700',
      color: c.accentText,
    },
    costBlock: {
      gap: 2,
    },
    costCurrency: {
      fontSize: fontSizes.caption,
      fontWeight: '700',
      color: c.muted,
    },
    costRow: {
      minHeight: layout.minHitTarget,
      justifyContent: 'center',
    },
    costText: {
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
      color: c.ink,
    },
    unusedRow: {
      flexDirection: 'column',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    unusedHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    thumb: {
      width: THUMB_SIZE,
      height: THUMB_SIZE,
      borderRadius: 9,
      overflow: 'hidden',
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.divider,
    },
    thumbImage: {
      width: '100%',
      height: '100%',
    },
    unusedLabel: {
      flex: 1,
      fontSize: fontSizes.bodySmall,
      color: c.ink,
    },
    minis: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: spacing.xs + 2,
      flexWrap: 'wrap',
      rowGap: spacing.sm,
    },
    pinned: {
      flexShrink: 1,
      fontSize: fontSizes.caption,
      fontWeight: '700',
      color: c.positiveText,
    },
    statusNote: {
      flexShrink: 1,
      fontSize: fontSizes.caption,
      fontWeight: '600',
      color: c.muted,
    },
    undoRow: {
      alignItems: 'center',
      gap: spacing.xs,
    },
    undoText: {
      fontSize: fontSizes.bodySmall,
      color: c.ink,
      textAlign: 'center',
    },
  }),
);
