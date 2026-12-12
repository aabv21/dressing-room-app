import { Image } from 'expo-image';
import { Crop } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';

import { tapHaptic } from '../ui/feedback';
import { fontSizes, layout } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

const TILE_SIZE = 34;
const OVERLAP = -10;
const VISIBLE_SHOTS = 5;

/**
 * The latest shots as overlapping 34 pt squares, newest on top (`zIndex`, against RN's paint order).
 * Only the last 5 show, since the strip doesn't scroll; older shots still count toward the total.
 * `onRemoveLast` and `onEditLast` act on the newest shot, before it becomes a garment.
 */
export function ShotStrip({
  uris,
  onRemoveLast,
  onEditLast,
}: {
  uris: readonly string[];
  onRemoveLast?: () => void;
  onEditLast?: () => void;
}): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { t } = useI18n();
  const firstVisibleIndex = Math.max(0, uris.length - VISIBLE_SHOTS);
  const visible = uris.slice(firstVisibleIndex);
  const strip = (
    // Decorative: the camera's shot counter already says how many photos there are, and the tiles
    // have nothing to name, so screen readers skip them.
    <View
      style={styles.row}
      testID="shot-strip"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {visible.map((uri, offset) => {
        // The position in the full list: a URI can repeat, and the on-screen offset shifts as shots arrive.
        const shotIndex = firstVisibleIndex + offset;
        return (
          <View
            key={shotIndex}
            style={[styles.tile, offset === 0 ? styles.firstTile : null, { zIndex: offset }]}
          >
            <Image source={{ uri }} style={styles.image} testID={`shot-strip-tile-${String(offset)}`} />
          </View>
        );
      })}
    </View>
  );
  if (uris.length === 0 || (onRemoveLast === undefined && onEditLast === undefined)) return strip;
  return (
    <View style={styles.withActions}>
      <View>
        {strip}
        {/* The newest tile doubles as an undo: a blurry or double shot comes off before it becomes a garment. */}
        {onRemoveLast === undefined ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('camera.removeLast')}
            onPress={() => {
              tapHaptic('selection');
              onRemoveLast();
            }}
            hitSlop={(layout.minHitTarget - TILE_SIZE) / 2}
            style={styles.removeLast}
          >
            <View style={styles.removeBadge}>
              <Text style={styles.removeBadgeText}>×</Text>
            </View>
          </Pressable>
        )}
      </View>
      {onEditLast === undefined ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('camera.editLast')}
          onPress={() => {
            tapHaptic('selection');
            onEditLast();
          }}
          hitSlop={(layout.minHitTarget - TILE_SIZE) / 2}
          style={styles.editLast}
        >
          <Crop size={16} color={c.night} />
        </Pressable>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
    },
    withActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    editLast: {
      width: TILE_SIZE,
      height: TILE_SIZE,
      borderRadius: TILE_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.surface,
    },
    tile: {
      width: TILE_SIZE,
      height: TILE_SIZE,
      borderRadius: 9,
      borderWidth: 2,
      borderColor: c.night,
      marginLeft: OVERLAP,
      overflow: 'hidden',
      backgroundColor: c.commit,
    },
    firstTile: {
      marginLeft: 0,
    },
    removeLast: {
      position: 'absolute',
      right: 0,
      top: 0,
      width: TILE_SIZE,
      height: TILE_SIZE,
    },
    removeBadge: {
      position: 'absolute',
      top: -6,
      right: -6,
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: c.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    removeBadgeText: {
      color: c.night,
      fontSize: fontSizes.bodySmall,
      fontWeight: '800',
      lineHeight: 15,
    },
    image: {
      width: '100%',
      height: '100%',
    },
  }),
);
