// Build: pick an outfit piece by piece (slot rows, the active row's garments in a grid), then "How
// does it look?"; `?planFor=` plans it, `?logFor=` logs a past day, `?ids=` opens an outfit to adjust.
import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { CalendarCheck, CalendarPlus, Sparkles } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../auth/AuthProvider';
import { ClosetGrid } from '../../closet/ClosetGrid';
import { useCloset } from '../../closet/ClosetProvider';
import { isActive, toGridItems } from '../../closet/closetSelectors';
import { GARMENT_CATEGORIES, OCCASIONS, slotOf, type GarmentCategory, type Occasion, type Slot } from '../../closet/catalog';
import { pluralKey, useI18n } from '../../i18n';
import { localDate } from '../../lib/localDate';
import type { RequestError } from '../../lib/requestResult';
import { PlanDayStrip } from '../../planner/PlanDayStrip';
import { formatPlanDay, planDays } from '../../planner/planCache';
import { parseLogFor, parseOutfitLink, pastDays, prefillSelection } from '../../outfits/buildParams';
import {
  canRate,
  retainSelection,
  selectGarment,
  selectionIds,
  type BuildSelection,
} from '../../outfits/buildSelection';
import { pieceLabel } from '../../outfits/outfitDisplay';
import { outfitIdentity } from '../../outfits/outfitIdentity';
import { logWear } from '../../outfits/outfitRepository';
import { logWearOrQueue } from '../../outfits/wearQueue';
import { announceForAccessibility } from '../../ui/a11y';
import { ActionNotice } from '../../ui/ActionNotice';
import type { AnchoredCta } from '../../ui/AnchoredCta';
import { ChipGroup } from '../../ui/ChipGroup';
import { Screen, ScreenTitle, useScreenContentInsets } from '../../ui/Screen';
import { useLargeText } from '../../ui/layout';
import { fontSizes, layout, selectionRing, spacing } from '../../ui/theme';
import { makeStyles } from '../../ui/useTheme';

type RowKey = 'top' | 'bottom' | 'shoes' | 'extra';

type Row = { key: RowKey; slots: readonly Slot[]; optional: boolean };

/** The slot rows, top to bottom. A one-piece is picked in the Bottom row and then stands in for both. */
const TOP_ROW: Row = { key: 'top', slots: ['top'], optional: false };
const ROWS: readonly Row[] = [
  TOP_ROW,
  { key: 'bottom', slots: ['bottom', 'one_piece'], optional: false },
  { key: 'shoes', slots: ['shoes'], optional: false },
  { key: 'extra', slots: ['outerwear', 'bag', 'headwear', 'accessory'], optional: true },
];

const NO_DAYS: ReadonlySet<string> = new Set();
/** How a past day's link key starts, to tell that mode when leaving it. */
const LOG_KEY = 'log:';

// ChipGroup's chips are 36 pt tall with hitSlop up to the 44 pt minimum.
const CHIP_SLOP = (layout.minHitTarget - 36) / 2;

function rowOf(key: RowKey): Row {
  return ROWS.find((row) => row.key === key) ?? TOP_ROW;
}

function isFilled(row: Row, selection: BuildSelection): boolean {
  return Object.keys(selection).some((slot) => (row.slots as readonly string[]).includes(slot));
}

/** The required rows still empty, top to bottom; a one-piece fills the Top row too. */
function missingRows(selection: BuildSelection): Row[] {
  const onePiece = selection.one_piece !== undefined;
  return ROWS.filter((row) => !row.optional && !(row.key === 'top' && onePiece) && !isFilled(row, selection));
}

/** The first required row still empty after a prefill, so the grid opens where a pick is missing. */
function firstMissingKey(selection: BuildSelection): RowKey {
  return missingRows(selection)[0]?.key ?? 'top';
}

/** "a top, a bottom and shoes". */
function joinList(items: readonly string[], and: string): string {
  const last = items.at(-1);
  return items.length < 2 || last === undefined ? (last ?? '') : `${items.slice(0, -1).join(', ')} ${and} ${last}`;
}

function SlotRow({
  label,
  value,
  chosen,
  active,
  onPress,
}: {
  label: string;
  value: string;
  chosen: boolean;
  active: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  // At the largest text sizes the value goes whole under the label instead of being cut to one line.
  const largeText = useLargeText();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      accessibilityHint={t('build.slot.hint')}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[
        styles.slot,
        largeText ? styles.slotStacked : null,
        chosen ? null : styles.slotEmpty,
        active ? styles.slotActive : null,
      ]}
    >
      <Text style={styles.slotLabel}>{label}</Text>
      <Text style={chosen ? styles.slotValue : styles.slotPlaceholder} {...(largeText ? {} : { numberOfLines: 1 })}>
        {value}
      </Text>
    </Pressable>
  );
}

/** The banner over the rows in a mode other than rating: what's happening, and a way out. */
function ModeBanner({
  text,
  cancelLabel,
  disabled = false,
  onCancel,
}: {
  text: string;
  cancelLabel: string;
  disabled?: boolean;
  onCancel: () => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <View style={styles.planning}>
      <Text style={styles.planningText}>{text}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={cancelLabel}
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={CHIP_SLOP}
        onPress={onCancel}
        style={disabled ? styles.dimmed : null}
      >
        <Text style={styles.planningCancel}>{t('build.planning.cancel')}</Text>
      </Pressable>
    </View>
  );
}

export default function BuildScreen(): React.JSX.Element {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const { userId } = useAuth();
  const navigation = useNavigation<{ setParams: (params: { logFor: undefined }) => void; isFocused: () => boolean }>();
  const params = useLocalSearchParams<{
    planFor?: string;
    logFor?: string;
    ids?: string;
    occasion?: string;
    saved?: string;
    link?: string;
  }>();
  const today = localDate();
  // One mode at a time: a past day, else an outfit to adjust, else a day to plan; anything else
  // (an old link) rates as usual.
  const logFor = parseLogFor(params.logFor, today);
  const outfitLink = logFor === null ? parseOutfitLink(params) : null;
  const planFor =
    logFor === null && outfitLink === null && typeof params.planFor === 'string' && planDays(today).includes(params.planFor)
      ? params.planFor
      : null;
  const insets = useScreenContentInsets();
  const { garments, thumbUrls, refresh, status } = useCloset();
  const [picked, setPicked] = useState<BuildSelection>({});
  const [activeKey, setActiveKey] = useState<RowKey>('top');
  const [category, setCategory] = useState<GarmentCategory | 'all'>('all');
  const [occasion, setOccasion] = useState<Occasion | null>(null);
  const [logDay, setLogDay] = useState<string | null>(null);
  const [dropped, setDropped] = useState(0);
  const [logError, setLogError] = useState<RequestError | null>(null);
  const [logBusy, setLogBusy] = useState(false);

  // A past day may have been worn in a piece that's in the laundry or lent now; only a donated one has left.
  const logging = logFor !== null;
  const available = useMemo(
    () => garments.filter((item) => item.category !== null && (logging ? isActive(item) : item.status === 'available')),
    [garments, logging],
  );
  const byId = useMemo(() => new Map(available.map((item) => [item.id, item])), [available]);
  const usable = useMemo(() => new Set(byId.keys()), [byId]);

  // Each link applies once, when the closet is there to read it: a new one (another day, or another
  // "Edit in Build" tap) starts over from it.
  const linkKey =
    logFor !== null
      ? `${LOG_KEY}${logFor}`
      : outfitLink === null
        ? null
        : `edit:${params.link ?? ''}:${params.ids ?? ''}:${params.occasion ?? ''}:${params.saved ?? ''}`;
  const [appliedKey, setAppliedKey] = useState<string | null>(null);
  if (linkKey !== appliedKey && status !== 'loading') {
    // Storing derived state during render (React's documented pattern): the link changed.
    setAppliedKey(linkKey);
    setCategory('all');
    setLogError(null);
    if (logFor !== null) {
      setPicked({});
      setLogDay(logFor);
      setOccasion(null);
      setDropped(0);
      setActiveKey('top');
    } else if (outfitLink !== null) {
      const prefilled = prefillSelection(outfitLink.ids, byId);
      setPicked(prefilled.selection);
      setOccasion(outfitLink.occasion);
      setDropped(prefilled.dropped + outfitLink.skipped);
      setActiveKey(firstMissingKey(prefilled.selection));
    } else if (appliedKey?.startsWith(LOG_KEY) === true) {
      // Out of a past day to plan one: what was worn then isn't a start for another day.
      setPicked({});
    }
  }
  // The link a wear being sent belongs to may be gone by the time it's answered.
  const currentLink = useRef(linkKey);
  useEffect(() => {
    currentLink.current = linkKey;
  }, [linkKey]);

  // A piece deleted or sent to the laundry elsewhere leaves the outfit.
  const selection = useMemo(() => retainSelection(picked, usable), [picked, usable]);
  // A piece that left also leaves the picks, so it isn't re-picked behind the user's back on return.
  const [prunedFor, setPrunedFor] = useState(usable);
  if (prunedFor !== usable) {
    setPrunedFor(usable);
    // On top of a link applied just above: a mode switch changes the usable pieces in the same render.
    setPicked((current) => retainSelection(current, usable));
  }
  const chosen = useMemo(() => selectionIds(selection).flatMap((id) => byId.get(id) ?? []), [selection, byId]);
  const selectedIds = useMemo(() => new Set(chosen.map((item) => item.id)), [chosen]);

  const onePiece = selection.one_piece !== undefined;
  const visibleRows = onePiece ? ROWS.filter((row) => row.key !== 'top') : ROWS;
  // The Top row hides behind a chosen one-piece; its slot is the Bottom row's then.
  const active = rowOf(activeKey === 'top' && onePiece ? 'bottom' : activeKey);

  const rowGarments = useMemo(
    () => available.filter((item) => item.category !== null && active.slots.includes(slotOf(item.category))),
    [available, active],
  );
  const categories = useMemo(() => {
    const present = new Set(rowGarments.map((item) => item.category));
    return GARMENT_CATEGORIES.filter((value) => present.has(value));
  }, [rowGarments]);
  // A filter whose last piece just left (laundry, delete) falls back to everything.
  const activeCategory = category !== 'all' && !categories.includes(category) ? 'all' : category;

  const items = useMemo(
    () =>
      toGridItems(
        activeCategory === 'all' ? rowGarments : rowGarments.filter((item) => item.category === activeCategory),
        thumbUrls,
        'all',
        t,
      ),
    [rowGarments, activeCategory, thumbUrls, t],
  );

  const chipOptions = useMemo(
    () => [
      { value: 'all' as const, label: t('build.chip.all') },
      ...categories.map((value) => ({ value, label: t(`garment.category.${value}`) })),
    ],
    [categories, t],
  );

  const onChipChange = useCallback((next: (GarmentCategory | 'all')[]) => {
    // Tapping the selected chip clears a single-select ChipGroup; that means "All" here.
    setCategory(next[0] ?? 'all');
  }, []);

  const onPressItem = useCallback(
    (id: string) => {
      const item = byId.get(id);
      if (item === undefined) return;
      const next = selectGarment(selection, item);
      setPicked(next);
      // A pick in a required row moves on to the next empty one below it; the optional row holds several.
      if (!selectionIds(next).includes(id) || active.optional) return;
      const after = ROWS.slice(ROWS.indexOf(active) + 1);
      const upNext = missingRows(next).find((row) => after.includes(row));
      if (upNext !== undefined) {
        setActiveKey(upNext.key);
        setCategory('all');
      }
    },
    [byId, selection, active, setPicked],
  );

  const rowValue = (row: Row): { value: string; chosen: boolean } => {
    const pieces = chosen
      .filter((item) => item.category !== null && row.slots.includes(slotOf(item.category)))
      .map((item) => pieceLabel(item, t));
    if (pieces.length > 0) return { value: `${pieces.join(', ')} ✓`, chosen: true };
    return { value: row.optional ? t('build.optional') : t('build.pick'), chosen: false };
  };

  const rowLabel = (row: Row): string => {
    return row.key === 'bottom' && onePiece ? t('build.slot.one_piece') : t(`build.slot.${row.key}`);
  };

  const cancelEdit = (): void => {
    setPicked({});
    setDropped(0);
    setOccasion(null);
    router.setParams({ ids: undefined, occasion: undefined, saved: undefined, link: undefined });
  };
  const cancelLog = (): void => {
    setPicked({});
    setLogError(null);
    router.setParams({ logFor: undefined });
  };

  let banner: React.ReactNode = null;
  if (logFor !== null) {
    banner = (
      <>
        <ModeBanner text={t('build.log.title')} cancelLabel={t('build.log.cancel.label')} disabled={logBusy} onCancel={cancelLog} />
        <PlanDayStrip
          days={pastDays(today)}
          selected={logDay ?? logFor}
          planned={NO_DAYS}
          label={t('build.log.days')}
          onSelect={(day) => {
            setLogDay(day);
            setLogError(null);
          }}
        />
      </>
    );
  } else if (outfitLink !== null) {
    banner = (
      <>
        <ModeBanner
          text={outfitLink.savedId === null ? t('build.editing') : t('build.editing.saved')}
          cancelLabel={t('build.editing.cancel.label')}
          onCancel={cancelEdit}
        />
        {dropped === 0 ? null : <Text style={styles.dropped}>{t(pluralKey('build.dropped', dropped), { count: dropped })}</Text>}
      </>
    );
  } else if (planFor !== null) {
    banner = (
      <ModeBanner
        text={t('build.planning', { day: formatPlanDay(locale, planFor) })}
        cancelLabel={t('build.planning.cancel.label')}
        onCancel={() => {
          router.setParams({ planFor: undefined });
        }}
      />
    );
  }
  const occasionRow =
    logFor !== null || outfitLink !== null ? (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow} contentContainerStyle={styles.chipRowContent}>
        <ChipGroup
          options={OCCASIONS.map((value) => ({ value, label: t(`occasion.${value}`) }))}
          selected={occasion === null ? [] : [occasion]}
          onChange={([next]: Occasion[]) => {
            setOccasion(next ?? null);
          }}
          multiple={false}
          wrap={false}
          accessibilityLabel={t('build.occasion')}
        />
      </ScrollView>
    ) : null;

  const header = (
    <View style={styles.header}>
      <ScreenTitle title={t('screen.build')} />
      {banner}
      {occasionRow}
      <View style={styles.rows}>
        {visibleRows.map((row) => {
          const { value, chosen: isChosen } = rowValue(row);
          return (
            <SlotRow
              key={row.key}
              label={rowLabel(row)}
              value={value}
              chosen={isChosen}
              active={row.key === active.key}
              onPress={() => {
                setActiveKey(row.key);
                setCategory('all');
              }}
            />
          );
        })}
      </View>
      {categories.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipRow}
          contentContainerStyle={styles.chipRowContent}
        >
          <ChipGroup
            options={chipOptions}
            selected={[activeCategory]}
            onChange={onChipChange}
            multiple={false}
            wrap={false}
            accessibilityLabel={t('build.filter')}
          />
        </ScrollView>
      ) : null}
    </View>
  );

  const complete = canRate(selection);
  const ids = selectionIds(selection).join(',');
  const missing = joinList(
    missingRows(selection).map((row) => t(`today.missing.${row.key === 'extra' ? 'accessory' : row.key}`)),
    t('rate.and'),
  );
  // Each outfit keeps one wear id per day until it's logged, so a lost answer can't log it twice.
  const wearIds = useRef(new Map<string, string>());
  const sending = useRef(false);
  const logPastDay = useCallback(async () => {
    const day = logDay ?? logFor;
    if (sending.current || userId === null || day === null) return;
    sending.current = true;
    setLogBusy(true);
    setLogError(null);
    const garmentIds = selectionIds(selection);
    const link = currentLink.current;
    const key = `${day}|${outfitIdentity(garmentIds)}`;
    const wearId = wearIds.current.get(key) ?? randomUUID();
    wearIds.current.set(key, wearId);
    // Offline the wear waits in the queue like any other, and the Diary shows it already.
    const outcome = await logWearOrQueue(userId, { wearId, garmentIds, wornOn: day, occasion, score: null }, logWear);
    sending.current = false;
    setLogBusy(false);
    if (outcome.status === 'failed') {
      setLogError(outcome.error);
      announceForAccessibility(t(`outfit.error.${outcome.error}`));
      return;
    }
    wearIds.current.delete(key);
    if (outcome.status === 'logged') void refresh();
    // Another link took Build over meanwhile: its picks are its own.
    if (currentLink.current !== link) return;
    setPicked({});
    // Build's own params, and the Diary only if the user is still here: `router` acts on the screen in front.
    const stayed = navigation.isFocused();
    navigation.setParams({ logFor: undefined });
    if (stayed) router.navigate({ pathname: '/closet', params: { segment: 'diary', day } });
  }, [navigation, logDay, logFor, occasion, refresh, selection, t, userId, setLogBusy, setLogError, setPicked]);

  const savedId = outfitLink?.savedId ?? null;
  const cta = useMemo<React.ComponentProps<typeof AnchoredCta>>(() => {
    if (logFor !== null) {
      return {
        primary: {
          label: complete || missing === '' ? t('build.log') : t('build.log.missing', { slots: missing }),
          tone: 'commit',
          icon: CalendarPlus,
          disabled: !complete || logBusy,
          onPress: () => {
            void logPastDay();
          },
        },
        ...(logError === null ? {} : { notice: <ActionNotice tone="error">{t(`outfit.error.${logError}`)}</ActionNotice> }),
      };
    }
    if (planFor !== null) {
      return {
        primary: {
          label: complete || missing === '' ? t('build.plan') : t('build.plan.missing', { slots: missing }),
          tone: 'commit',
          icon: CalendarCheck,
          disabled: !complete,
          onPress: () => {
            // Back to rating once the outfit leaves, so the tab isn't left in plan mode.
            router.setParams({ planFor: undefined });
            router.push({ pathname: '/plan', params: { day: planFor, ids } });
          },
        },
      };
    }
    return {
      primary: {
        // Disabled, it says what's missing instead of leaving the user to guess.
        label: complete || missing === '' ? t('build.rate') : t('build.rate.missing', { slots: missing }),
        tone: 'ai',
        icon: Sparkles,
        disabled: !complete,
        onPress: () => {
          // An adjusted outfit keeps its occasion, and a saved one its id for "Save changes".
          const link = outfitLink === null ? {} : { ...(occasion === null ? {} : { occasion }), ...(savedId === null ? {} : { saved: savedId }) };
          router.push({ pathname: '/rate', params: { ids, ...link } });
        },
      },
    };
  }, [t, complete, ids, missing, planFor, logFor, logBusy, logError, logPastDay, outfitLink, occasion, savedId]);

  return (
    <Screen scroll={false} cta={cta}>
      <ClosetGrid
        items={items}
        header={header}
        contentInset={insets}
        onPressItem={onPressItem}
        selectedIds={selectedIds}
        emptyText={t('build.empty')}
      />
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    header: {
      gap: spacing.sm + 2,
    },
    planning: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    planningText: {
      flexShrink: 1,
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    planningCancel: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    dimmed: {
      opacity: 0.4,
    },
    dropped: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    rows: {
      gap: 6,
    },
    // At least 44 pt tall to be tapped.
    slot: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingHorizontal: 12,
      paddingVertical: 7,
      backgroundColor: c.glass[85],
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: 13,
    },
    slotStacked: {
      flexDirection: 'column',
      alignItems: 'flex-start',
      justifyContent: 'center',
      gap: 2,
    },
    slotEmpty: {
      backgroundColor: 'transparent',
      borderStyle: 'dashed',
      borderColor: c.dashed,
    },
    slotActive: {
      borderColor: c.selected,
      boxShadow: selectionRing,
    },
    slotLabel: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    slotValue: {
      flexShrink: 1,
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    slotPlaceholder: {
      flexShrink: 1,
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    // Bleeds to the screen edges so chips scroll out under them (the Closet tab's chip row).
    chipRow: {
      marginHorizontal: -spacing.md,
      marginVertical: -CHIP_SLOP,
    },
    chipRowContent: {
      paddingHorizontal: spacing.md,
      paddingVertical: CHIP_SLOP,
    },
  }),
);
