import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { memo, useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatWearCount, useI18n, type Locale } from '../i18n';
import { useAndroidRipple, pressedStyle, tapHaptic } from '../ui/feedback';
import { fontSizes, radii, spacing, textScale } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';

export type GridItem = {
  id: string;
  /** Empty while the photo has no signed URL yet: the cell shows only its label and wear count. */
  thumbUri: string;
  /** expo-image's cache key; stable across re-signed URLs of the same photo version. */
  cacheKey?: string;
  wearCount: number;
  label: string;
  /** A short status shown on the cell (e.g. "In the laundry"). */
  badge?: string;
  /** Shown in place of the wear count: a family member's piece says whose it is. */
  caption?: string;
};

/** A status cell rendered before the garments (e.g. "Processing 3 photos…"). */
export type LeadingTile = {
  label: string;
  tone?: 'progress' | 'error';
  onPress?: () => void;
};

const LEADING_KEY = '__leading__';
const MVCP_DISABLED = { disabled: true } as const;
type Cell = GridItem | typeof LEADING_KEY;

const NUM_COLUMNS = 3;
// Half the 6 pt grid gap, padded by each cell; the list's padding drops by as much so outer edges align
// with the screen title.
const CELL_INSET = 3;

const GridCell = memo(function GridCell({
  item,
  locale,
  onPress,
  onLongPress,
  selected,
}: {
  item: GridItem;
  locale: Locale;
  onPress?: ((id: string) => void) | undefined;
  onLongPress?: ((id: string) => void) | undefined;
  /** Undefined when the grid has no selection (the closet); otherwise whether this cell is chosen. */
  selected?: boolean | undefined;
}): React.JSX.Element {
  const androidRipple = useAndroidRipple();
  const styles = useStyles();
  // Keyed on the URI rather than a plain boolean: FlashList recycles this component instance for
  // other items, and a `failed` flag would otherwise hide every later item's image in this cell.
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const showImage = item.thumbUri !== '' && failedUri !== item.thumbUri;
  const wearCountText = item.caption ?? formatWearCount(item.wearCount, locale);
  const source = useMemo(
    () => (item.cacheKey === undefined ? { uri: item.thumbUri } : { uri: item.thumbUri, cacheKey: item.cacheKey }),
    [item.thumbUri, item.cacheKey],
  );

  const onError = useCallback(() => {
    setFailedUri(item.thumbUri);
  }, [item.thumbUri]);

  const onCellPress = useCallback(() => {
    tapHaptic('selection');
    onPress?.(item.id);
  }, [onPress, item.id]);
  const onCellLongPress = useCallback(() => {
    tapHaptic('commit');
    onLongPress?.(item.id);
  }, [onLongPress, item.id]);

  const accessibilityLabel = [item.label, item.badge, wearCountText].filter((part) => part !== undefined).join(', ');

  return (
    <View style={styles.cell} testID={`grid-cell-${item.id}`}>
      <Pressable
        android_ripple={onPress ? androidRipple : undefined}
        style={({ pressed }) => [styles.cellInner, selected === true ? styles.cellSelected : null, pressed && Platform.OS === 'ios' && pressedStyle]}
        onPress={onPress ? onCellPress : undefined}
        onLongPress={onLongPress ? onCellLongPress : undefined}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={selected === undefined ? undefined : { selected }}
        // The overlays are capped to stay in their corners; a long press shows the cell enlarged (iOS).
        accessibilityShowsLargeContentViewer
        accessibilityLargeContentTitle={accessibilityLabel}
      >
        {showImage ? (
          <Image
            source={source}
            style={styles.image}
            recyclingKey={item.id}
            cachePolicy="disk"
            contentFit="contain"
            transition={100}
            onError={onError}
            testID={`grid-thumb-${item.id}`}
            accessibilityIgnoresInvertColors
          />
        ) : null}
        {item.badge === undefined ? null : (
          <Text style={styles.badge} numberOfLines={1} maxFontSizeMultiplier={textScale.overlay}>
            {item.badge}
          </Text>
        )}
        <Text style={styles.wearCount} numberOfLines={1} maxFontSizeMultiplier={textScale.overlay}>
          {wearCountText}
        </Text>
      </Pressable>
    </View>
  );
});

function LeadingCell({ tile }: { tile: LeadingTile }): React.JSX.Element {
  const styles = useStyles();
  const error = tile.tone === 'error';
  return (
    <View style={styles.cell} testID="grid-leading-tile">
      <Pressable
        style={[styles.cellInner, styles.leading, error ? styles.leadingError : null]}
        onPress={tile.onPress}
        disabled={tile.onPress === undefined}
        accessibilityRole={tile.onPress ? 'button' : undefined}
        accessibilityLabel={tile.label}
      >
        <Text style={[styles.leadingText, error ? styles.leadingTextError : null]}>{tile.label}</Text>
      </Pressable>
    </View>
  );
}

export function ClosetGrid(props: {
  items: readonly GridItem[];
  /** Rendered above the cells and scrolls with them (FlashList's `ListHeaderComponent`). */
  header?: React.ReactElement;
  /** Content padding that keeps the first and last rows clear of overlaid chrome. */
  contentInset?: { top: number; bottom: number };
  onPressItem?: (id: string) => void;
  /** The closet's way into selecting several garments. */
  onLongPressItem?: (id: string) => void;
  onScrollActiveChange?: (active: boolean) => void;
  /** A status cell placed before the garments; with it, an empty closet still renders the grid. */
  leadingTile?: LeadingTile;
  /** Cells to show as chosen (an accent ring and `accessibilityState.selected`); unset, cells have no selection state. */
  selectedIds?: ReadonlySet<string>;
  /** The text shown when there are no cells; defaults to the closet's "add your favorites". */
  /** What an empty grid says; null says nothing (a loading or error state above already does). */
  emptyText?: string | null;
}): React.JSX.Element {
  const styles = useStyles();
  const { items, header, contentInset, onPressItem, onLongPressItem, onScrollActiveChange, leadingTile, selectedIds, emptyText } =
    props;
  const { t, locale } = useI18n();
  const insetTop = contentInset?.top ?? 0;
  const insetBottom = contentInset?.bottom ?? 0;

  const contentContainerStyle = useMemo(
    () => ({
      paddingTop: insetTop,
      paddingBottom: Math.max(0, insetBottom - CELL_INSET),
      paddingHorizontal: spacing.md - CELL_INSET,
    }),
    [insetTop, insetBottom],
  );

  const data = useMemo<readonly Cell[]>(
    () => (leadingTile === undefined ? items : [LEADING_KEY, ...items]),
    [items, leadingTile],
  );

  const renderItem = useCallback(
    ({ item }: { item: Cell }) =>
      item === LEADING_KEY ? (
        leadingTile === undefined ? null : <LeadingCell tile={leadingTile} />
      ) : (
        <GridCell
          item={item}
          locale={locale}
          onPress={onPressItem}
          onLongPress={onLongPressItem}
          selected={selectedIds?.has(item.id)}
        />
      ),
    [onPressItem, onLongPressItem, locale, leadingTile, selectedIds],
  );

  const keyExtractor = useCallback((item: Cell) => (item === LEADING_KEY ? LEADING_KEY : item.id), []);
  const getItemType = useCallback((item: Cell) => (item === LEADING_KEY ? 'leading' : 'garment'), []);

  const onScrollBegin = useCallback(() => {
    onScrollActiveChange?.(true);
  }, [onScrollActiveChange]);

  const onScrollEnd = useCallback(() => {
    onScrollActiveChange?.(false);
  }, [onScrollActiveChange]);

  // A drag released at ~zero velocity has no momentum phase, so `onScrollEndDrag` clears `active` too
  // (else `useFrameStats` counts idle frames forever); a following `onMomentumScrollBegin` sets it again.
  const onScrollEndDrag = useCallback(() => {
    onScrollActiveChange?.(false);
  }, [onScrollActiveChange]);

  const empty = useMemo(
    () =>
      emptyText === null ? null : (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{emptyText ?? t('grid.empty')}</Text>
        </View>
      ),
    [emptyText, t, styles],
  );

  // One FlashList whether or not cells remain, so the header (the closet's search field) never
  // remounts and loses its focus when a filter empties the grid.
  return (
    <FlashList
      data={data}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      getItemType={getItemType}
      // New garments arrive at the top; FlashList's default anchoring scrolled the title and goal card
      // off-screen on every upload.
      maintainVisibleContentPosition={MVCP_DISABLED}
      // The selection lives outside `data`, so a change must still re-render the visible cells.
      extraData={selectedIds}
      numColumns={NUM_COLUMNS}
      ListHeaderComponent={header}
      ListHeaderComponentStyle={styles.header}
      ListEmptyComponent={empty}
      onScrollBeginDrag={onScrollBegin}
      onScrollEndDrag={onScrollEndDrag}
      onMomentumScrollBegin={onScrollBegin}
      onMomentumScrollEnd={onScrollEnd}
      contentContainerStyle={contentContainerStyle}
    />
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    header: {
      paddingHorizontal: CELL_INSET,
      paddingBottom: spacing.sm - CELL_INSET,
    },
    cell: {
      flex: 1,
      padding: CELL_INSET,
    },
    cellInner: {
      aspectRatio: 1,
      backgroundColor: c.photoTile,
      borderRadius: radii.cell,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      position: 'relative',
    },
    // A 2 pt violet border with a soft halo.
    cellSelected: {
      borderWidth: 2,
      borderColor: c.accent,
      boxShadow: c.selectionRing,
    },
    // A cut-out is cropped to the garment, so it gets a margin inside the cell.
    image: {
      width: '84%',
      height: '84%',
    },
    badge: {
      position: 'absolute',
      top: 4,
      left: 4,
      maxWidth: '90%',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: radii.pill,
      overflow: 'hidden',
      backgroundColor: c.tint,
      color: c.accentText,
      fontSize: fontSizes.micro,
      fontWeight: '700',
    },
    leading: {
      backgroundColor: c.tint,
      padding: spacing.sm,
    },
    leadingError: {
      backgroundColor: c.errorTint,
    },
    leadingText: {
      color: c.accentText,
      fontSize: fontSizes.micro,
      fontWeight: '700',
      lineHeight: 13,
      textAlign: 'center',
    },
    leadingTextError: {
      color: c.error,
    },
    // Over the garment's edge: a translucent backing keeps it readable.
    wearCount: {
      position: 'absolute',
      bottom: 3,
      right: 4,
      paddingHorizontal: 4,
      borderRadius: 6,
      backgroundColor: c.glass[95],
      overflow: 'hidden',
      fontSize: fontSizes.micro,
      color: c.muted,
    },
    empty: {
      padding: spacing.lg,
      alignItems: 'center',
    },
    emptyText: {
      color: c.muted,
      textAlign: 'center',
    },
  }),
);
