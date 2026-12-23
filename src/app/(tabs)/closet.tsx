import { useNetworkState } from 'expo-network';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { Camera, ChevronRight, EyeOff, ImagePlus, ListChecks, WashingMachine, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../auth/AuthProvider';
import { AddSourceSheet } from '../../closet/AddSourceSheet';
import { BulkActionsSheet } from '../../closet/BulkActionsSheet';
import { bulkOutcomeText } from '../../closet/bulkOutcome';
import { ClosetGrid, type LeadingTile } from '../../closet/ClosetGrid';
import { useCloset, usePendingPolling } from '../../closet/ClosetProvider';
import { useFirstOutfitNote } from '../../closet/firstOutfitNote';
import { laundryGarments } from '../../closet/laundry';
import { LaundryNote } from '../../closet/LaundryNote';
import {
  categoryCounts,
  type ColorFilter,
  firstOutfitProgress,
  hasAnyColor,
  isActive,
  isSuggestable,
  toGridItems,
  reviewQueue,
  slotCounts,
} from '../../closet/closetSelectors';
import { GARMENT_CATEGORIES, PALETTE_HEX, SLOTS, type GarmentCategory, type Slot } from '../../closet/catalog';
import { matchesSearch } from '../../closet/closetSearch';
import { sortGarments, useClosetSort } from '../../closet/closetSort';
import { ClosetSearchField, SortControl } from '../../closet/ClosetToolbar';
import { DiarySegment } from '../../closet/DiarySegment';
import { SavedSegment } from '../../closet/SavedSegment';
import { SegmentTabs } from '../../closet/SegmentTabs';
import { StatsSegment } from '../../closet/StatsSegment';
import { GoalCard } from '../../closet/GoalCard';
import { FamilySegment } from '../../household/FamilySegment';
import { nameOf, peersOf } from '../../household/householdModel';
import { useHousehold } from '../../household/HouseholdProvider';
import { perfFixtureItems } from '../../closet/perfFixtureItems';
import { useUploadQueue } from '../../closet/UploadQueueProvider';
import { useBulkActions, type BulkAction } from '../../closet/useBulkActions';
import { useNow } from '../../closet/useNow';
import { pluralKey, useI18n } from '../../i18n';
import { PERF_HUD_HEIGHT, PerfHud } from '../../perf/PerfHud';
import { useFrameStats } from '../../perf/useFrameStats';
import { announceForAccessibility } from '../../ui/a11y';
import { ActionNotice, UndoNotice } from '../../ui/ActionNotice';
import type { AnchoredCta } from '../../ui/AnchoredCta';
import { ChipGroup } from '../../ui/ChipGroup';
import { useLargeText } from '../../ui/layout';
import { Screen, ScreenTitle, useScreenContentInsets } from '../../ui/Screen';
import { fontSizes, layout, OTHER_SWATCH, radii, spacing } from '../../ui/theme';
import { makeStyles, useTheme } from '../../ui/useTheme';

// NOTE: fixture mode is temporary (perf-gate builds only; the env var is a LAN URL to `pnpm perf:serve`,
// never a secret; empty = unset); upgrade path: remove it once the gate runs on real Supabase garments.
function perfFixturesUrl(): string | undefined {
  const url = process.env.EXPO_PUBLIC_PERF_FIXTURES_URL;
  return url ? url : undefined;
}

const CLOCK_TICK_MS = 30_000;
// ChipGroup's chips are 36 pt tall with hitSlop up to the 44 pt minimum.
const CHIP_SLOP = (layout.minHitTarget - 36) / 2;

const noop = (): void => undefined;

// Owns the frame stats so their ~500 ms updates re-render only the HUD, never the list it measures.
function LivePerfHud({ active }: { active: boolean }): React.JSX.Element {
  const { stats, reset } = useFrameStats(active);
  return <PerfHud stats={stats} onReset={reset} />;
}

function PerfFixtureCloset({ baseUrl }: { baseUrl: string }): React.JSX.Element {
  const { t } = useI18n();
  const insets = useScreenContentInsets();
  const items = useMemo(() => perfFixtureItems(baseUrl), [baseUrl]);
  const [scrolling, setScrolling] = useState(false);
  const title = t('screen.closet');
  const header = useMemo(() => <ScreenTitle title={title} />, [title]);
  const contentInset = useMemo(
    () => ({ top: insets.top + PERF_HUD_HEIGHT, bottom: insets.bottom }),
    [insets.top, insets.bottom],
  );

  // Disabled, but its fade sits over the scrolling grid as in the real closet, so the gate is representative.
  const cta = useMemo<React.ComponentProps<typeof AnchoredCta>>(
    () => ({
      secondary: { label: t('closet.addFrom'), tone: 'ghost', icon: ImagePlus, onPress: noop, disabled: true },
      primary: { label: t('closet.burstMode'), tone: 'commit', icon: Camera, onPress: noop, disabled: true },
    }),
    [t],
  );

  return (
    <Screen scroll={false} cta={cta}>
      <ClosetGrid
        items={items}
        header={header}
        contentInset={contentInset}
        onScrollActiveChange={setScrolling}
      />
      <LivePerfHud active={scrolling} />
    </Screen>
  );
}

/** Where the goal card was, once the closet makes an outfit: a link to Today and its dismiss. */
function FirstOutfitNote({ onOpen, onDismiss }: { onOpen: () => void; onDismiss: () => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const label = t('closet.firstOutfit.ready');
  return (
    <View style={styles.note}>
      <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onOpen} style={styles.noteLink}>
        <Text style={styles.bannerText}>{label}</Text>
        <ChevronRight size={18} color={c.accentText} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('closet.firstOutfit.dismiss')}
        onPress={onDismiss}
        style={styles.noteDismiss}
      >
        <X size={16} color={c.accentText} />
      </Pressable>
    </View>
  );
}

function ReviewBanner({ count }: { count: number }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const label = t(pluralKey('closet.reviewBanner', count), { count });
  return (
    <Pressable
      style={styles.banner}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        router.push('/review');
      }}
    >
      <Text style={styles.bannerText}>{label}</Text>
      <ChevronRight size={18} color={c.accentText} />
    </Pressable>
  );
}

/** Opens Laundry day while anything is in the laundry. */
function LaundryBanner({ count }: { count: number }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const label = t(pluralKey('closet.laundryDay', count), { count });
  return (
    <Pressable
      style={styles.banner}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        router.push('/laundry');
      }}
    >
      <WashingMachine size={18} color={c.accentText} />
      <Text style={[styles.bannerText, styles.bannerFill]}>{label}</Text>
      <ChevronRight size={18} color={c.accentText} />
    </Pressable>
  );
}

type Segment = 'items' | 'stats' | 'diary' | 'saved' | 'family';

const SEGMENTS: readonly Segment[] = ['items', 'stats', 'diary', 'saved'];
/** With someone else in the household (and the owner's flag on), their shared pieces get a fifth segment. */
const WITH_FAMILY: readonly Segment[] = [...SEGMENTS, 'family'];

function ClosetTabs({ segments, value, onChange }: { segments: readonly Segment[]; value: Segment; onChange: (next: Segment) => void }): React.JSX.Element {
  const { t } = useI18n();
  const options = useMemo(() => segments.map((segment) => ({ value: segment, label: t(`closet.segment.${segment}`) })), [segments, t]);
  return <SegmentTabs options={options} value={value} onChange={onChange} accessibilityLabel={t('closet.segments')} />;
}

/** The Items segment's dismissible chip for Stats' color filter. */
function ColorFilterChip({ filter, onClear }: { filter: ColorFilter; onClear: () => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const label = filter.id === 'other' ? t('stats.colors.other') : t(`garment.color.${filter.id}`);
  const swatch = filter.id === 'other' ? OTHER_SWATCH : PALETTE_HEX[filter.id];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('closet.colorFilter.clear', { color: label })}
      hitSlop={CHIP_SLOP}
      onPress={onClear}
      style={styles.colorChip}
    >
      <View style={[styles.colorSwatch, { backgroundColor: swatch }]} />
      <Text style={styles.colorChipText}>{label}</Text>
      <X size={14} color={c.accentText} />
    </Pressable>
  );
}

/** The chip over Today's "See excluded pieces": the grid shows only pieces out of suggestions. */
function ExcludedFilterChip({ onClear }: { onClear: () => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('closet.excludedFilter.clear')}
      hitSlop={CHIP_SLOP}
      onPress={onClear}
      style={styles.colorChip}
    >
      <EyeOff size={14} color={c.accentText} />
      <Text style={styles.colorChipText}>{t('closet.excludedFilter')}</Text>
      <X size={14} color={c.accentText} />
    </Pressable>
  );
}

/** While selecting: how many are chosen, "Select all" (the cells shown) and Cancel. */
function SelectionBar({
  count,
  onSelectAll,
  onCancel,
}: {
  count: number;
  onSelectAll: () => void;
  onCancel: () => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const largeText = useLargeText();
  return (
    <View style={[styles.tools, largeText ? styles.stacked : null]} testID="closet-selection-bar">
      <Text style={styles.selectionCount} accessibilityLiveRegion="polite">
        {t(pluralKey('closet.select.count', count), { count })}
      </Text>
      <View style={styles.selectionButtons}>
        <Pressable accessibilityRole="button" onPress={onSelectAll} style={styles.toolButton}>
          <Text style={styles.toolButtonText}>{t('closet.select.all')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onCancel} style={styles.toolButton}>
          <Text style={styles.toolButtonText}>{t('closet.cancel')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function ItemsSegment({
  tabs,
  filter,
  onFilterChange,
  colorFilter,
  onClearColor,
  excludedOnly,
  onClearExcluded,
}: {
  tabs: React.ReactNode;
  filter: Slot | 'all';
  onFilterChange: (next: Slot | 'all') => void;
  colorFilter: ColorFilter | null;
  onClearColor: () => void;
  excludedOnly: boolean;
  onClearExcluded: () => void;
}): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const insets = useScreenContentInsets();
  const { garments, thumbUrls, status } = useCloset();
  const queue = useUploadQueue();
  const [category, setCategory] = useState<GarmentCategory | 'all'>('all');

  // A pending garment joins the review queue once stale (10 minutes), so the clock ticks the banner.
  const now = useNow(CLOCK_TICK_MS);
  const reviewCount = useMemo(() => reviewQueue(garments, now).length, [garments, now]);

  const activeCount = useMemo(() => garments.filter(isActive).length, [garments]);
  const laundryCount = useMemo(() => laundryGarments(garments).length, [garments]);
  const firstOutfit = useMemo(() => firstOutfitProgress(garments), [garments]);
  const { userId } = useAuth();
  // Only a read that answered: an offline closet with no saved copy shows [] but isn't empty.
  const note = useFirstOutfitNote(userId, firstOutfit.complete, status === 'ready');
  const { dismiss: dismissNote } = note;
  const openToday = useCallback(() => {
    dismissNote();
    router.push('/');
  }, [dismissNote]);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useClosetSort(userId);
  // Above the large-text scale the tool rows stack, so a label grows without pushing a button off.
  const largeText = useLargeText();
  // The search and sort apply before the chips, which count what every filter leaves.
  const shown = useMemo(() => {
    const kept = garments.filter((g) => (!excludedOnly || !isSuggestable(g)) && matchesSearch(g, query, t));
    return sortGarments(kept, sort);
  }, [garments, excludedOnly, query, t, sort]);
  const colorSet = useMemo(() => (colorFilter === null ? undefined : new Set(colorFilter.colors)), [colorFilter]);
  // The chips count what the color, excluded and search filters leave, so "All" matches the grid.
  const visible = useMemo(
    () => (colorSet === undefined ? shown : shown.filter((g) => hasAnyColor(g, colorSet))),
    [shown, colorSet],
  );
  const visibleCount = useMemo(() => visible.filter(isActive).length, [visible]);
  const counts = useMemo(() => new Map(Object.entries(slotCounts(visible))), [visible]);
  // A filter whose slot just emptied (e.g. its last garment was deleted) falls back to everything.
  const activeFilter = filter !== 'all' && !counts.has(filter) ? 'all' : filter;
  // In catalog order; a chosen category that just emptied falls back to all.
  const categories = useMemo(() => {
    const present = categoryCounts(visible, activeFilter);
    return GARMENT_CATEGORIES.filter((value) => present.has(value));
  }, [visible, activeFilter]);
  const activeCategory = category !== 'all' && !categories.includes(category) ? 'all' : category;
  const { household } = useHousehold();
  const borrowerName = useCallback((id: string) => nameOf(household, id), [household]);
  const items = useMemo(
    () =>
      toGridItems(shown, thumbUrls, activeFilter, t, colorSet, activeCategory === 'all' ? undefined : activeCategory, borrowerName),
    [shown, thumbUrls, activeFilter, t, colorSet, activeCategory, borrowerName],
  );
  const categoryOptions = useMemo(
    () => [
      { value: 'all' as const, label: t('build.chip.all') },
      ...categories.map((value) => ({ value, label: t(`garment.category.${value}`) })),
    ],
    [categories, t],
  );
  const onCategoryChange = useCallback((next: (GarmentCategory | 'all')[]) => {
    setCategory(next[0] ?? 'all');
  }, []);

  const chipOptions = useMemo(() => {
    const options: { value: Slot | 'all'; label: string }[] = [
      { value: 'all', label: t('closet.chip.all', { count: visibleCount }) },
    ];
    for (const slot of SLOTS) {
      const count = counts.get(slot);
      if (count !== undefined) {
        options.push({ value: slot, label: t('closet.chip.slot', { label: t(`garment.slot.${slot}`), count }) });
      }
    }
    return options;
  }, [counts, visibleCount, t]);

  const onChipChange = useCallback(
    (next: (Slot | 'all')[]) => {
      // Tapping the selected chip clears a single-select ChipGroup; that means "All" here.
      onFilterChange(next[0] ?? 'all');
      // Another slot has other categories: the category filter starts over.
      setCategory('all');
    },
    [onFilterChange],
  );

  const { retryFailed, discardFailed } = queue;
  const showFailedOptions = useCallback(() => {
    Alert.alert(t('closet.failed.title'), t('closet.failed.message'), [
      { text: t('closet.failed.cancel'), style: 'cancel' },
      { text: t('closet.failed.discard'), style: 'destructive', onPress: discardFailed },
      { text: t('closet.failed.retry'), onPress: retryFailed },
    ]);
  }, [t, retryFailed, discardFailed]);

  const { pending, failed } = queue;
  const network = useNetworkState();
  // Unknown counts as online, so the usual label stays until the device says otherwise.
  const offline = network.isConnected === false || network.isInternetReachable === false;
  const leadingTile = useMemo<LeadingTile | undefined>(() => {
    if (pending > 0) {
      return { label: t(pluralKey(offline ? 'closet.waiting' : 'closet.processing', pending), { count: pending }) };
    }
    if (failed > 0) {
      return { label: t(pluralKey('closet.failed', failed), { count: failed }), tone: 'error', onPress: showFailedOptions };
    }
    return undefined;
  }, [pending, failed, offline, t, showFailedOptions]);

  // Selecting: null when off. Only cells still shown count, so a search can't act on hidden ones.
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  const selecting = selection !== null;
  const chosen = useMemo(
    () => (selection === null ? [] : items.flatMap((item) => (selection.has(item.id) ? [item.id] : []))),
    [selection, items],
  );
  const toggle = useCallback((id: string) => {
    setSelection((current) => {
      const next = new Set(current ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const onPressItem = useCallback(
    (id: string) => {
      if (selecting) toggle(id);
      else router.push(`/garment/${id}`);
    },
    [selecting, toggle],
  );
  const onLongPressItem = useCallback(
    (id: string) => {
      if (selecting) toggle(id);
      else setSelection(new Set([id]));
    },
    [selecting, toggle],
  );
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const startSelecting = useCallback(() => {
    setBulkNotice(null);
    setSelection(new Set());
  }, []);
  const stopSelecting = useCallback(() => {
    setBulkNotice(null);
    setSelection(null);
  }, []);
  const selectAll = useCallback(() => {
    setSelection(new Set(items.map((item) => item.id)));
  }, [items]);

  const bulk = useBulkActions();
  const [actionsOpen, setActionsOpen] = useState(false);
  const act = useCallback(
    async (action: BulkAction) => {
      setActionsOpen(false);
      setBulkNotice(null);
      const result = await bulk.run(action, chosen);
      const outcome = bulkOutcomeText(action, result, t);
      announceForAccessibility(outcome.text);
      if (outcome.ok) {
        setSelection(null);
      } else {
        // The failed ones stay selected, ready for another try.
        setBulkNotice(outcome.text);
        setSelection(new Set(result.failed));
      }
    },
    [bulk, chosen, t],
  );
  const { undoDonate } = bulk;
  const undo = useCallback(async () => {
    const result = await undoDonate();
    if (result === null) return;
    if (result.failed.length === 0) {
      setBulkNotice(null);
      announceForAccessibility(t('closet.bulk.undone'));
    } else {
      const { text } = bulkOutcomeText('available', result, t);
      setBulkNotice(text);
      announceForAccessibility(text);
    }
  }, [undoDonate, t]);

  const header = (
    <View style={styles.header}>
      <ScreenTitle title={t('screen.closet')} />
      {tabs}
      {status === 'offline' ? <Text style={styles.offline}>{t('closet.offline')}</Text> : null}
      {status === 'loading' && garments.length === 0 ? (
        // The first read on a fresh launch: a spinner, not the empty closet's goal card.
        <ActivityIndicator accessibilityLabel={t('closet.loading')} color={c.accent} style={styles.loading} />
      ) : firstOutfit.complete ? (
        note.visible ? <FirstOutfitNote onOpen={openToday} onDismiss={dismissNote} /> : null
      ) : (
        <GoalCard progress={firstOutfit} />
      )}
      {reviewCount > 0 ? <ReviewBanner count={reviewCount} /> : null}
      {laundryCount > 0 && !selecting ? (
        <>
          <LaundryNote />
          <LaundryBanner count={laundryCount} />
        </>
      ) : null}
      {activeCount > 0 || selecting ? (
        <>
          <ClosetSearchField value={query} onChange={setQuery} />
          {selection === null ? (
            <View style={[styles.tools, largeText ? styles.stacked : null]} testID="closet-tools">
              <SortControl value={sort} onChange={setSort} />
              <Pressable accessibilityRole="button" onPress={startSelecting} style={styles.toolButton}>
                <ListChecks size={14} color={c.accentText} />
                <Text style={styles.toolButtonText}>{t('closet.select')}</Text>
              </Pressable>
            </View>
          ) : (
            <SelectionBar count={chosen.length} onSelectAll={selectAll} onCancel={stopSelecting} />
          )}
        </>
      ) : null}
      {colorFilter === null ? null : <ColorFilterChip filter={colorFilter} onClear={onClearColor} />}
      {excludedOnly ? <ExcludedFilterChip onClear={onClearExcluded} /> : null}
      {activeCount > 0 ? (
        // One row that scrolls sideways rather than wrapping under the header.
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipRow}
          contentContainerStyle={styles.chipRowContent}
        >
          <ChipGroup
            options={chipOptions}
            selected={[activeFilter]}
            onChange={onChipChange}
            multiple={false}
            accessibilityLabel={t('closet.filter')}
          />
        </ScrollView>
      ) : null}
      {categories.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipRow}
          contentContainerStyle={styles.chipRowContent}
        >
          <ChipGroup
            options={categoryOptions}
            selected={[activeCategory]}
            onChange={onCategoryChange}
            multiple={false}
            accessibilityLabel={t('closet.filterCategory')}
          />
        </ScrollView>
      ) : null}
    </View>
  );

  const [addOpen, setAddOpen] = useState(false);

  let notice: React.ReactNode = undefined;
  if (bulkNotice !== null) {
    notice = <ActionNotice tone="error">{bulkNotice}</ActionNotice>;
  } else if (bulk.donated !== null && !selecting) {
    notice = (
      <UndoNotice
        label={t('outfit.undo')}
        hint={t('closet.bulk.undoHint')}
        onPress={() => {
          void undo();
        }}
      />
    );
  }
  const cta = useMemo<React.ComponentProps<typeof AnchoredCta>>(
    () =>
      selecting
        ? {
            primary: {
              label: t('closet.select.actions'),
              tone: 'commit',
              icon: ListChecks,
              disabled: chosen.length === 0 || bulk.busy,
              onPress: () => {
                setBulkNotice(null);
                setActionsOpen(true);
              },
            },
          }
        : {
            secondary: {
              label: t('closet.addFrom'),
              tone: 'ghost',
              icon: ImagePlus,
              onPress: () => {
                setAddOpen(true);
              },
            },
            primary: {
              label: t('closet.burstMode'),
              tone: 'commit',
              icon: Camera,
              onPress: () => {
                router.push('/camera');
              },
            },
          },
    [t, selecting, chosen.length, bulk.busy],
  );

  return (
    <Screen scroll={false} cta={notice === undefined ? cta : { ...cta, notice }}>
      <ClosetGrid
        items={items}
        header={header}
        contentInset={insets}
        onPressItem={onPressItem}
        onLongPressItem={onLongPressItem}
        {...(selection === null ? {} : { selectedIds: selection })}
        {...(leadingTile === undefined ? {} : { leadingTile })}
        {...(query.trim() === '' ? {} : { emptyText: t('closet.search.empty', { query: query.trim() }) })}
      />
      {addOpen ? (
        <AddSourceSheet
          onClose={() => {
            setAddOpen(false);
          }}
        />
      ) : null}
      {actionsOpen ? (
        <BulkActionsSheet
          count={chosen.length}
          household={household !== null}
          onChoose={(action) => {
            void act(action);
          }}
          onClose={() => {
            setActionsOpen(false);
          }}
        />
      ) : null}
    </Screen>
  );
}

const DAY_PARAM = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Items | Stats | Diary | Saved, each under the same title and pills. `?segment=` opens one (the rating's
 * "See it in Saved"); `?day=` opens the Diary on a day (a past day just logged, a garment's history).
 */
function RealCloset(): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const focused = useIsFocused();
  const { userId } = useAuth();
  const { enabled: householdOn, household } = useHousehold();
  const segments = householdOn && peersOf(household, userId).length > 0 ? WITH_FAMILY : SEGMENTS;
  const [chosen, setSegment] = useState<Segment>('items');
  // Family falls back to Items once there's no one left to share with.
  const segment = segments.includes(chosen) ? chosen : 'items';
  const { segment: requested, slot, show, day } = useLocalSearchParams<{ segment?: string; slot?: string; show?: string; day?: string }>();
  const opened = segments.find((value) => value === requested);
  if (opened !== undefined && opened !== segment) {
    // Storing derived state during render (React's documented pattern); the effect clears the param.
    setSegment(opened);
  }
  useEffect(() => {
    if (opened !== undefined) router.setParams({ segment: undefined });
  }, [opened]);
  const openedDay = typeof day === 'string' && DAY_PARAM.test(day) ? day : null;
  // Kept until the Diary has opened on it.
  const [dayLink, setDayLink] = useState<string | null>(null);
  const dropDayLink = useCallback(() => {
    setDayLink(null);
  }, []);
  const [appliedDay, setAppliedDay] = useState<string | null>(null);
  if (openedDay !== appliedDay) {
    setAppliedDay(openedDay);
    if (openedDay !== null) {
      setSegment('diary');
      setDayLink(openedDay);
    }
  }
  useEffect(() => {
    if (openedDay !== null) router.setParams({ day: undefined });
  }, [openedDay]);
  const [filter, setFilter] = useState<Slot | 'all'>('all');
  const [colorFilter, setColorFilter] = useState<ColorFilter | null>(null);
  const [excludedOnly, setExcludedOnly] = useState(false);
  // Today's way out of an empty list: Items on one slot (`?slot=`) or on the pieces out of
  // suggestions (`?show=excluded`), each with the other filters cleared; a new `itemsKey` remounts
  // Items, so its own category chip starts over too.
  const [itemsKey, setItemsKey] = useState(0);
  const openedSlot = SLOTS.find((value) => value === slot);
  const openedExcluded = show === 'excluded';
  // Each link applies once, even onto the same filter; the effect below then clears the param.
  const request = openedSlot !== undefined ? `slot:${openedSlot}` : openedExcluded ? 'excluded' : null;
  const [applied, setApplied] = useState<string | null>(null);
  if (request !== applied) {
    setApplied(request);
    if (request !== null) {
      setSegment('items');
      setFilter(openedSlot ?? 'all');
      setExcludedOnly(openedExcluded);
      setColorFilter(null);
      setItemsKey((current) => current + 1);
    }
  }
  useEffect(() => {
    if (openedSlot !== undefined || openedExcluded) router.setParams({ slot: undefined, show: undefined });
  }, [openedSlot, openedExcluded]);
  // Polls pending extractions whichever segment shows, so Items is current on return.
  usePendingPolling(focused);

  const onColorSelect = useCallback((next: ColorFilter) => {
    setColorFilter(next);
    setSegment('items');
  }, []);
  const clearColor = useCallback(() => {
    setColorFilter(null);
  }, []);
  const clearExcluded = useCallback(() => {
    setExcludedOnly(false);
  }, []);

  const tabs = <ClosetTabs segments={segments} value={segment} onChange={setSegment} />;

  if (segment === 'family') return <FamilySegment tabs={tabs} />;
  if (segment === 'items') {
    return (
      <ItemsSegment
        key={itemsKey}
        tabs={tabs}
        filter={filter}
        onFilterChange={setFilter}
        colorFilter={colorFilter}
        onClearColor={clearColor}
        excludedOnly={excludedOnly}
        onClearExcluded={clearExcluded}
      />
    );
  }
  return (
    <Screen title={t('screen.closet')}>
      <View style={styles.segmentBody}>
        {tabs}
        {segment === 'stats' ? <StatsSegment onColorSelect={onColorSelect} /> : null}
        {segment === 'diary' ? <DiarySegment openDay={dayLink} onDayOpened={dropDayLink} /> : null}
        {segment === 'saved' ? <SavedSegment /> : null}
      </View>
    </Screen>
  );
}

export default function ClosetScreen() {
  const baseUrl = perfFixturesUrl();
  return baseUrl ? <PerfFixtureCloset baseUrl={baseUrl} /> : <RealCloset />;
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    header: {
      gap: spacing.sm + 2,
    },
    // Screen's own 8 pt gap sits between the title and this block; the rest matches Items' header.
    segmentBody: {
      gap: spacing.sm + 2,
    },
    tools: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    stacked: {
      flexDirection: 'column',
      alignItems: 'flex-start',
    },
    toolButton: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      borderRadius: radii.pill,
    },
    toolButtonText: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    selectionCount: {
      flexShrink: 1,
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    selectionButtons: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
    },
    colorChip: {
      alignSelf: 'flex-start',
      minHeight: 36,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
    },
    colorSwatch: {
      width: 12,
      height: 12,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: c.swatchEdge,
    },
    colorChipText: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    loading: {
      alignSelf: 'center',
      marginVertical: spacing.lg,
    },
    // Bleeds to the screen edges with the first chip still aligned to the title; the vertical padding
    // keeps the chips' 44 pt hitSlop inside the scroll view, which would clip touches to the 36 pt chip.
    chipRow: {
      marginHorizontal: -spacing.md,
      marginVertical: -CHIP_SLOP,
    },
    chipRowContent: {
      paddingHorizontal: spacing.md,
      paddingVertical: CHIP_SLOP,
    },
    offline: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    banner: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: radii.cell,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
    },
    bannerFill: {
      flex: 1,
    },
    bannerText: {
      flexShrink: 1,
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    note: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radii.cell,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
    },
    noteLink: {
      flex: 1,
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingLeft: 14,
      paddingVertical: 10,
    },
    noteDismiss: {
      minWidth: layout.minHitTarget,
      minHeight: layout.minHitTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
