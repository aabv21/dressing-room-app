// The Closet tab's Diary segment: a month of wears, a past day added through Build, and an outfit photo
// per wear. Deleting a wear (photo first) lowers its pieces' counts and clears today's "Logged ✓".
import { Image } from 'expo-image';
import { router, useIsFocused } from 'expo-router';
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { pluralKey, useI18n } from '../i18n';
import type { RequestError } from '../lib/requestResult';
import { localDate } from '../lib/localDate';
import { pastDays } from '../outfits/buildParams';
import { orderPieces } from '../outfits/outfitDisplay';
import { OutfitStack } from '../outfits/OutfitStack';
import { outfitIdentity, unmarkWornToday } from '../outfits/wornToday';
import { monthGrid } from '../stats/periods';
import { diaryByDay } from '../stats/statsModel';
import { dequeueWear, queuedWears } from '../outfits/wearQueue';
import { useWears } from '../stats/useWears';
import { deleteWear, type WearWithItems } from '../stats/wearsRepository';
import { useLargeText } from '../ui/layout';
import { colors, fonts, fontSizes, layout, radii, selectionRing, spacing, textScale } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';
import { slotOf } from './catalog';
import { useCloset } from './ClosetProvider';
import { dateFormat, formatDayTitle, formatMonthDay, formatMonthTitle, utcDate } from './dayLabels';
import type { Garment } from './garmentRepository';
import { useWearPhotos, type PhotoProblem } from './useWearPhotos';
import { WearPhotoSheet, type PhotoStep } from './WearPhotoSheet';

type Month = { year: number; month: number };
type Cell = { day: string; inMonth: boolean };

const NAV_SIZE = 32;
const NAV_SLOP = (layout.minHitTarget - NAV_SIZE) / 2;
const MINI_HEIGHT = 28;
const MINI_SLOP = (layout.minHitTarget - MINI_HEIGHT) / 2;
function monthOf(day: string): Month {
  return { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) };
}

function shiftMonth({ year, month }: Month, delta: number): Month {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function monthKey({ year, month }: Month): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

/** `monthGrid`'s six weeks without the trailing ones that hold no day of the month. */
function visibleWeeks(cells: readonly Cell[]): Cell[][] {
  const weeks: Cell[][] = [];
  for (let start = 0; start < cells.length; start += 7) {
    const week = cells.slice(start, start + 7);
    if (week.some((cell) => cell.inMonth)) weeks.push(week);
  }
  return weeks;
}

/** The thumbnail piece of a wear: its first top or one-piece in display order, else its first piece. */
function thumbPiece(wear: WearWithItems, byId: ReadonlyMap<string, Garment>): Garment | undefined {
  const pieces = orderPieces(wear.garmentIds.flatMap((id) => byId.get(id) ?? []));
  return (
    pieces.find((g) => g.category !== null && ['top', 'one_piece'].includes(slotOf(g.category))) ?? pieces[0]
  );
}

function DayCell({
  cell,
  today,
  selected,
  thumb,
  thumbUri,
  label,
  onPress,
}: {
  cell: Cell;
  today: boolean;
  selected: boolean;
  thumb: Garment | undefined;
  thumbUri: string | undefined;
  label: string;
  onPress: ((day: string) => void) | undefined;
}): React.JSX.Element {
  const styles = useStyles();
  const worn = onPress !== undefined;
  const largeText = useLargeText();
  const style = [
    styles.cell,
    worn ? styles.cellWorn : null,
    today ? styles.cellToday : null,
    selected ? styles.cellSelected : null,
    cell.inMonth ? null : styles.cellOut,
  ];
  const content = (
    <>
      <Text
        style={[styles.cellNumber, worn ? styles.cellNumberWorn : null, today ? styles.cellNumberToday : null]}
        maxFontSizeMultiplier={textScale.calendar}
      >
        {Number(cell.day.slice(8, 10))}
      </Text>
      {thumb === undefined || thumbUri === undefined ? null : (
        <Image
          testID={`diary-thumb-${cell.day}`}
          source={{ uri: thumbUri, cacheKey: `${thumb.id}:thumb:${String(thumb.photo_version)}` }}
          style={[styles.cellThumb, largeText ? styles.cellThumbLarge : null]}
          cachePolicy="disk"
          contentFit="contain"
          accessibilityIgnoresInvertColors
        />
      )}
    </>
  );
  if (onPress === undefined) {
    return (
      <View
        testID={`diary-cell-${cell.day}`}
        style={style}
        accessible={cell.inMonth}
        accessibilityLabel={label}
        importantForAccessibility={cell.inMonth ? 'yes' : 'no-hide-descendants'}
        accessibilityElementsHidden={!cell.inMonth}
      >
        {content}
      </View>
    );
  }
  return (
    <Pressable
      testID={`diary-cell-${cell.day}`}
      style={style}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={() => {
        onPress(cell.day);
      }}
    >
      {content}
    </Pressable>
  );
}

/** A wear's outfit photo, its state, and what can be done with it, as the card shows them. */
type CardPhoto = {
  at: string | null;
  thumbUrl: string | undefined;
  /** Still in the offline queue: no row to attach a photo to yet. */
  queued: boolean;
  saving: boolean;
  /** The wear itself is being deleted: a photo added now would belong to nothing. */
  deleting: boolean;
  problem: PhotoProblem | null;
  onAdd: () => void;
  onOpen: () => void;
};

function WearCard({
  wear,
  title,
  byId,
  thumbUrls,
  busy,
  error,
  photo,
  onDelete,
}: {
  wear: WearWithItems;
  title: string;
  byId: ReadonlyMap<string, Garment>;
  thumbUrls: Map<string, string>;
  busy: boolean;
  error: RequestError | null;
  photo: CardPhoto;
  onDelete: (wear: WearWithItems) => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const pieces = useMemo(() => wear.garmentIds.flatMap((id) => byId.get(id) ?? []), [wear.garmentIds, byId]);
  const meta = [
    wear.occasion === null ? null : t(`occasion.${wear.occasion}`),
    wear.score === null ? null : `${String(wear.score)}%`,
  ]
    .filter((part) => part !== null)
    .join(' · ');
  const deleteLabel = t('diary.delete');
  const photoSource = useMemo(
    () => (photo.at === null || photo.thumbUrl === undefined ? null : { uri: photo.thumbUrl, cacheKey: `${wear.id}:thumb:${photo.at}` }),
    [photo.at, photo.thumbUrl, wear.id],
  );
  let photoNote: string | null = null;
  if (photo.saving) photoNote = t('diary.photo.saving');
  else if (photo.problem === 'denied') photoNote = t('diary.photo.denied');
  else if (photo.problem !== null) photoNote = t(`diary.photo.error.${photo.problem}`);
  else if (photo.queued) photoNote = t('diary.photo.queued');
  return (
    <View style={styles.wear} testID={`diary-wear-${wear.id}`}>
      <View style={styles.wearHeader}>
        <Text style={styles.wearTitle} accessibilityRole="header">
          {title}
        </Text>
        {meta === '' ? null : <Text style={styles.muted}>{meta}</Text>}
      </View>
      <View style={styles.wearBody}>
        <View style={styles.wearPieces}>
          <OutfitStack garments={pieces} thumbUrls={thumbUrls} compact />
        </View>
        {photo.at === null ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('diary.photo.open')}
            onPress={photo.onOpen}
            style={styles.photo}
          >
            {photoSource === null ? null : (
              <Image
                testID={`diary-photo-${wear.id}`}
                source={photoSource}
                style={styles.photoImage}
                cachePolicy="disk"
                contentFit="cover"
                accessibilityIgnoresInvertColors
              />
            )}
          </Pressable>
        )}
      </View>
      {photoNote === null ? null : (
        <Text
          style={photo.problem === null || photo.saving ? styles.muted : styles.error}
          {...(photo.problem === null || photo.saving ? { accessibilityLiveRegion: 'polite' as const } : { accessibilityRole: 'alert' as const })}
        >
          {photoNote}
        </Text>
      )}
      <View style={styles.wearFooter} testID={`diary-footer-${wear.id}`}>
        {error === null ? null : (
          <Text style={styles.error} accessibilityRole="alert">
            {t(`diary.deleteError.${error}`)}
          </Text>
        )}
        {photo.at !== null || photo.queued ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('diary.photo.add')}
            accessibilityState={{ disabled: photo.saving || photo.deleting }}
            disabled={photo.saving || photo.deleting}
            hitSlop={MINI_SLOP}
            onPress={photo.onAdd}
            style={[styles.mini, photo.saving || photo.deleting ? styles.dimmed : null]}
          >
            <Text style={[styles.miniText, styles.miniAccent]}>{t('diary.photo.add')}</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={deleteLabel}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          hitSlop={MINI_SLOP}
          onPress={() => {
            onDelete(wear);
          }}
          style={[styles.mini, busy ? styles.dimmed : null]}
        >
          <Text style={styles.miniText}>{deleteLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * The Diary segment's body, rendered under the Closet title and segment tabs. `openDay` (a link's day) opens
 * its month on it, once: `onDayOpened` then tells the Closet to drop it, since leaving the segment unmounts this.
 */
export function DiarySegment({
  openDay = null,
  onDayOpened,
}: {
  openDay?: string | null;
  onDayOpened?: () => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const { userId } = useAuth();
  const { garments, thumbUrls, refresh } = useCloset();
  const focused = useIsFocused();
  const [month, setMonth] = useState<Month>(() => monthOf(localDate()));
  const [picked, setPicked] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<{ id: string; error: RequestError } | null>(null);
  const [appliedDay, setAppliedDay] = useState<string | null>(null);
  if (openDay !== appliedDay) {
    // Storing derived state during render (React's documented pattern): a link arrived, or was dropped.
    setAppliedDay(openDay);
    if (openDay !== null) {
      setMonth(monthOf(openDay));
      setPicked(openDay);
    }
  }
  useEffect(() => {
    if (openDay !== null) onDayOpened?.();
  }, [openDay, onDayOpened]);

  const key = monthKey(month);
  const weeks = useMemo(() => visibleWeeks(monthGrid(month.year, month.month)), [month]);
  const lastDay = weeks.flat().filter((cell) => cell.inMonth).at(-1)?.day ?? `${key}-01`;

  // Refetched on focus (a wear logged on Today shows on return), on a month switch and after a delete.
  const { wears, offlineSince, failed, today, reload, removeLocal } = useWears(`${key}-01`, lastDay, {
    enabled: focused,
    record: 'merge',
  });
  // Read with the month's wears: a queued wear (sent or deleted since) moves both.
  const queuedIds = useMemo(
    () => new Set(userId === null ? [] : queuedWears(userId).map((queued) => queued.wearId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `wears` changes whenever the queue's rows can have
    [userId, wears],
  );
  const byDay = useMemo(() => diaryByDay(wears ?? []), [wears]);
  const byId = useMemo(() => new Map(garments.map((g) => [g.id, g])), [garments]);
  // Newest first, so the first wear's day is the latest worn one.
  const latestDay = wears?.[0]?.wornOn ?? null;
  const selectedDay = picked !== null && byDay.has(picked) ? picked : latestDay;
  const selectedWears = selectedDay === null ? [] : (byDay.get(selectedDay) ?? []);
  const isCurrentMonth = key >= today.slice(0, 7);
  const photos = useWearPhotos(selectedWears, wears);
  const [photoSheet, setPhotoSheet] = useState<{ wear: WearWithItems; step: PhotoStep } | null>(null);
  const closePhotoSheet = useCallback(() => {
    setPhotoSheet(null);
  }, []);

  const goTo = useCallback((delta: number) => {
    setMonth((current) => shiftMonth(current, delta));
    setPicked(null);
    setDeleteError(null);
  }, []);

  // One delete at a time: a second confirm tap (Android lets one through) is ignored before busy renders.
  const deleting = useRef(false);
  const remove = useCallback(
    async (wear: WearWithItems) => {
      if (deleting.current || userId === null) return;
      deleting.current = true;
      setDeletingId(wear.id);
      setDeleteError(null);
      // A wear still waiting in the offline queue never reached the server: it just leaves the queue.
      const result = dequeueWear(userId, wear.id) ? { ok: true as const } : await deleteWear(userId, wear.id);
      deleting.current = false;
      setDeletingId(null);
      if (!result.ok) {
        setDeleteError({ id: wear.id, error: result.error });
        return;
      }
      // Today's record holds the outfit, not the wear: keep it while another of today's wears is
      // the same outfit. Today is read at press time, so a diary left open past midnight is right.
      if (wear.wornOn === localDate()) {
        const identity = outfitIdentity(wear.garmentIds);
        const stillWorn = (wears ?? []).some(
          (w) => w.id !== wear.id && w.wornOn === wear.wornOn && outfitIdentity(w.garmentIds) === identity,
        );
        if (!stillWorn) unmarkWornToday(userId, wear.garmentIds);
      }
      removeLocal(wear.id);
      reload();
      void refresh();
    },
    [userId, wears, refresh, removeLocal, reload],
  );

  const confirmDelete = useCallback(
    (wear: WearWithItems) => {
      const message = photos.photoAtOf(wear) === null ? t('diary.deleteMessage') : t('diary.deleteMessage.photo');
      Alert.alert(t('diary.deleteTitle'), message, [
        { text: t('diary.cancel'), style: 'cancel' },
        {
          text: t('diary.delete'),
          style: 'destructive',
          onPress: () => {
            void remove(wear);
          },
        },
      ]);
    },
    [t, remove, photos],
  );

  const weekdays = useMemo(() => t('diary.weekdays').split(','), [t]);
  const count = wears?.length ?? 0;
  const prevLabel = t('diary.prev');
  const nextLabel = t('diary.next');

  return (
    <View style={styles.body}>
      <View style={styles.monthRow} testID="diary-month-row">
        <View style={styles.monthNav} testID="diary-month-nav">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={prevLabel}
            hitSlop={NAV_SLOP}
            onPress={() => {
              goTo(-1);
            }}
            style={styles.navButton}
          >
            <ChevronLeft size={20} color={colors.ink} />
          </Pressable>
          <Text style={styles.monthTitle} accessibilityRole="header">
            {formatMonthTitle(locale, month.year, month.month)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={nextLabel}
            accessibilityState={{ disabled: isCurrentMonth }}
            disabled={isCurrentMonth}
            hitSlop={NAV_SLOP}
            onPress={() => {
              goTo(1);
            }}
            style={[styles.navButton, isCurrentMonth ? styles.dimmed : null]}
          >
            <ChevronRight size={20} color={colors.ink} />
          </Pressable>
        </View>
        {count === 0 ? null : <Text style={styles.muted}>{t(pluralKey('diary.outfits', count), { count })}</Text>}
      </View>

      <View style={styles.calendar}>
        <View style={styles.week} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {weekdays.map((letter, index) => (
            // The letters repeat (M, T … S, S): the position is the identity.
            <Text key={`weekday-${String(index)}`} style={styles.weekday} maxFontSizeMultiplier={textScale.calendar}>
              {letter}
            </Text>
          ))}
        </View>
        {weeks.map((week) => (
          <View key={week[0]?.day} style={styles.week}>
            {week.map((cell) => {
              const dayWears = cell.inMonth ? byDay.get(cell.day) : undefined;
              const latest = dayWears?.[0];
              const thumb = latest === undefined ? undefined : thumbPiece(latest, byId);
              const isToday = cell.day === today;
              const label = [
                dateFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' }).format(utcDate(cell.day)),
                isToday ? t('diary.today') : null,
                dayWears === undefined
                  ? null
                  : t(pluralKey('diary.outfits', dayWears.length), { count: dayWears.length }),
              ]
                .filter((part) => part !== null)
                .join(', ');
              return (
                <DayCell
                  key={cell.day}
                  cell={cell}
                  today={isToday}
                  selected={cell.day === selectedDay}
                  thumb={thumb}
                  thumbUri={thumb === undefined ? undefined : thumbUrls.get(thumb.id)}
                  label={label}
                  onPress={dayWears === undefined ? undefined : setPicked}
                />
              );
            })}
          </View>
        ))}
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={() => {
          // The day picked when it can still be logged (a second outfit that day), else yesterday.
          const days = pastDays(localDate());
          const day = selectedDay !== null && days.includes(selectedDay) ? selectedDay : days[0];
          if (day !== undefined) router.navigate({ pathname: '/build', params: { logFor: day } });
        }}
        style={styles.addDay}
      >
        <CalendarPlus size={15} color={colors.accentText} />
        <Text style={styles.addDayText}>{t('diary.addPastDay')}</Text>
      </Pressable>

      {failed ? <Text style={styles.error}>{t('stats.error')}</Text> : null}
      {offlineSince === null ? null : (
        <Text style={styles.offline}>{t('stats.offline', { date: formatMonthDay(locale, offlineSince) })}</Text>
      )}
      {wears === null && !failed ? <ActivityIndicator color={colors.accent} style={styles.loading} /> : null}
      {wears !== null && wears.length === 0 ? <Text style={styles.empty}>{t('diary.empty')}</Text> : null}

      {selectedDay === null
        ? null
        : selectedWears.map((wear) => (
            <WearCard
              key={wear.id}
              wear={wear}
              title={formatDayTitle(locale, selectedDay)}
              byId={byId}
              thumbUrls={thumbUrls}
              // Offline, only a wear still in the queue can go: it never reached the server.
              // Nor one whose photo is still on its way: it would land after the entry is gone.
              busy={deletingId !== null || photos.saving.has(wear.id) || (offlineSince !== null && !queuedIds.has(wear.id))}
              error={deleteError?.id === wear.id ? deleteError.error : null}
              photo={{
                at: photos.photoAtOf(wear),
                thumbUrl: photos.thumbUrlOf(wear),
                queued: queuedIds.has(wear.id),
                saving: photos.saving.has(wear.id),
                deleting: deletingId === wear.id,
                problem: photos.problem?.wearId === wear.id ? photos.problem.problem : null,
                onAdd: () => {
                  setPhotoSheet({ wear, step: 'source' });
                },
                onOpen: () => {
                  setPhotoSheet({ wear, step: 'view' });
                },
              }}
              onDelete={confirmDelete}
            />
          ))}
      <WearPhotoSheet
        wearId={photoSheet?.wear.id ?? null}
        photoAt={photoSheet === null ? null : photos.photoAtOf(photoSheet.wear)}
        step={photoSheet?.step ?? 'source'}
        saving={photoSheet !== null && photos.saving.has(photoSheet.wear.id)}
        onStep={(step) => {
          setPhotoSheet((current) => (current === null ? null : { ...current, step }));
        }}
        onPick={(source) => {
          if (photoSheet === null) return;
          const { wear } = photoSheet;
          // The picker opens over the sheet, which closes once a photo is chosen (or not).
          void photos.pick(wear, source).then((uri) => {
            setPhotoSheet(null);
            if (uri !== null) void photos.save(wear, uri);
          });
        }}
        onRemove={() => {
          if (photoSheet === null) return;
          const { wear } = photoSheet;
          setPhotoSheet(null);
          void photos.remove(wear);
        }}
        onClose={closePhotoSheet}
      />
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    body: {
      gap: spacing.sm + 2,
    },
    // At a large text size the month title wraps between its arrows and the count goes under it,
    // so the next arrow never leaves the screen.
    monthRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    monthNav: {
      flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    navButton: {
      width: NAV_SIZE,
      height: NAV_SIZE,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.pill,
    },
    monthTitle: {
      flexShrink: 1,
      fontSize: fontSizes.title,
      ...fonts.heading,
      color: c.ink,
    },
    calendar: {
      gap: spacing.xs,
    },
    week: {
      flexDirection: 'row',
      gap: spacing.xs,
    },
    weekday: {
      flex: 1,
      textAlign: 'center',
      fontSize: fontSizes.micro,
      fontWeight: '700',
      // Calendar greys and a worn day's darker number; the muted ink is the lightest keeping 4.5:1 on the cells.
      color: c.muted,
    },
    cell: {
      flex: 1,
      aspectRatio: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: 'transparent',
      backgroundColor: c.glass[60],
      overflow: 'hidden',
    },
    cellWorn: {
      backgroundColor: c.surface,
      borderColor: c.hairline,
    },
    cellToday: {
      borderColor: c.accent,
    },
    cellSelected: {
      borderWidth: 2,
      borderColor: c.accent,
      boxShadow: selectionRing,
    },
    cellOut: {
      opacity: 0.35,
    },
    cellNumber: {
      fontSize: fontSizes.micro,
      lineHeight: 13,
      color: c.muted,
    },
    cellNumberWorn: {
      color: c.inkSoft,
      fontWeight: '600',
    },
    cellNumberToday: {
      color: c.accentText,
      fontWeight: '800',
    },
    cellThumb: {
      width: '58%',
      aspectRatio: 1,
      borderRadius: 6,
    },
    // Leaves room for the enlarged day number in the square cell.
    cellThumbLarge: {
      width: '46%',
    },
    loading: {
      paddingVertical: spacing.md,
    },
    empty: {
      textAlign: 'center',
      fontSize: fontSizes.bodySmall,
      color: c.muted,
      paddingVertical: spacing.sm,
    },
    wear: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: radii.cell + 2,
      padding: spacing.sm + 4,
      gap: spacing.sm,
    },
    // Wraps the occasion and score under the day when a large text size leaves no room for both.
    wearHeader: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      columnGap: spacing.sm,
    },
    wearTitle: {
      flexShrink: 1,
      fontSize: fontSizes.body,
      ...fonts.heading,
      color: c.ink,
    },
    wearBody: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    wearPieces: {
      flex: 1,
    },
    photo: {
      width: 72,
      aspectRatio: 3 / 4,
      borderRadius: radii.cell,
      overflow: 'hidden',
      backgroundColor: c.glass[60],
    },
    photoImage: {
      flex: 1,
    },
    addDay: {
      alignSelf: 'flex-start',
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    addDayText: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    // Wraps at a large text size; the gap keeps the buttons' hit areas apart.
    wearFooter: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 2 * MINI_SLOP,
    },
    muted: {
      fontSize: fontSizes.caption,
      color: c.muted,
    },
    error: {
      flexShrink: 1,
      fontSize: fontSizes.bodySmall,
      color: c.error,
    },
    offline: {
      fontSize: fontSizes.bodySmall,
      color: c.muted,
    },
    mini: {
      minHeight: MINI_HEIGHT,
      justifyContent: 'center',
      paddingHorizontal: spacing.sm + 4,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.hairline,
      backgroundColor: c.surface,
    },
    miniText: {
      fontSize: fontSizes.caption,
      fontWeight: '700',
      color: c.error,
    },
    miniAccent: {
      color: c.accentText,
    },
    dimmed: {
      opacity: 0.4,
    },
  }),
);
