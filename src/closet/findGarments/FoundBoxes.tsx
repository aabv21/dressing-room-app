// The photo with a numbered outline per box, and one row per box to keep it, adjust it or let the queue cut
// it out (docs/app.md#several-from-one-photo-srcclosetfindgarments).
import { Image } from 'expo-image';
import { Check, Crop } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { useI18n } from '../../i18n';
import { fontSizes, layout, radii, spacing } from '../../ui/theme';
import { makeStyles, useTheme } from '../../ui/useTheme';
import { fitFrame, type Frame } from '../photoEdit/cropRect';
import type { Preview } from '../photoEdit/renderEdit';
import { SwitchRow } from '../photoEdit/SwitchRow';
import { type FoundBox, whereOf } from './boxes';

/** The box's name in its row and its labels: "2. Jeans", or "3. Your box" for one the user drew. */
export function usePieceName(): (box: FoundBox, index: number) => string {
  const { t } = useI18n();
  return (box, index) =>
    box.category === null
      ? t('findGarments.pieceManual', { number: index + 1 })
      : t('findGarments.piece', { number: index + 1, category: t(`garment.category.${box.category}`) });
}

/**
 * The preview fitted in the stage with each box outlined and numbered: solid when kept, dimmed when not.
 * The outlines are drawing only; the rows below are the controls, for touch and screen readers alike.
 */
export function BoxOverlay({ preview, boxes, children }: { preview: Preview; boxes: readonly FoundBox[]; children?: React.ReactNode }): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const [frame, setFrame] = useState<Frame | null>(null);
  const onLayout = (event: LayoutChangeEvent): void => {
    const { width, height } = event.nativeEvent.layout;
    setFrame(fitFrame({ width, height }, preview.width / preview.height));
  };
  return (
    <View style={styles.stage} onLayout={onLayout} testID="found-boxes">
      {/* Fitted like `fitFrame`: contained and centered, so the outlines below line up with it. */}
      <Image
        source={{ uri: preview.uri }}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        accessible
        accessibilityRole="image"
        accessibilityLabel={t('findGarments.photo')}
        accessibilityIgnoresInvertColors
      />
      {frame === null ? null : (
        <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {boxes.map((box, index) => (
            <View
              key={box.id}
              style={[
                styles.outline,
                box.keep ? styles.kept : styles.left,
                {
                  left: frame.left + box.rect.x * frame.width,
                  top: frame.top + box.rect.y * frame.height,
                  width: box.rect.width * frame.width,
                  height: box.rect.height * frame.height,
                },
              ]}
            >
              <Text style={[styles.badge, box.keep ? styles.badgeKept : styles.badgeLeft]}>{index + 1}</Text>
            </View>
          ))}
        </View>
      )}
      {children}
    </View>
  );
}

/** One box: keep it (checkbox, its place as the value), adjust it, and remove its background or not. */
export function BoxRow({
  box,
  index,
  onToggleKeep,
  onToggleCutOut,
  onAdjust,
  disabled,
}: {
  box: FoundBox;
  index: number;
  onToggleKeep: () => void;
  onToggleCutOut: () => void;
  onAdjust: () => void;
  disabled: boolean;
}): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { t } = useI18n();
  const piece = usePieceName()(box, index);
  const where = t(`findGarments.where.${whereOf(box.rect)}`);
  return (
    <View style={styles.rowBlock}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={t('findGarments.keepLabel', { piece })}
          accessibilityValue={{ text: box.confidence === 'low' ? t('findGarments.whereUnsure', { where }) : where }}
          accessibilityState={{ checked: box.keep, disabled }}
          disabled={disabled}
          onPress={onToggleKeep}
          style={styles.keep}
        >
          <View style={[styles.checkbox, box.keep ? styles.checkboxOn : null]}>{box.keep ? <Check size={16} color={c.onFill} /> : null}</View>
          <Text style={[styles.piece, box.keep ? null : styles.pieceLeft]} numberOfLines={2}>
            {piece}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('findGarments.adjustLabel', { piece })}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onAdjust}
          style={styles.adjust}
        >
          <Crop size={16} color={c.onFill} />
          <Text style={styles.adjustLabel}>{t('findGarments.adjust')}</Text>
        </Pressable>
      </View>
      <SwitchRow
        testID={`find-cut-out-${box.id}`}
        label={t('findGarments.cutOut')}
        accessibilityLabel={t('findGarments.cutOutLabel', { piece })}
        hint={t('findGarments.cutOutHint')}
        showHint={false}
        disabled={disabled}
        value={box.cutOut}
        onChange={onToggleCutOut}
      />
    </View>
  );
}

const CHECKBOX = 24;

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    stage: {
      flex: 1,
      minHeight: 200,
      borderRadius: 16,
      overflow: 'hidden',
    },
    outline: {
      position: 'absolute',
      borderWidth: 2,
      borderRadius: 6,
    },
    kept: {
      borderColor: c.accentBright,
    },
    left: {
      borderColor: c.mutedOnDark,
      borderStyle: 'dashed',
    },
    badge: {
      position: 'absolute',
      top: -2,
      left: -2,
      minWidth: 20,
      paddingHorizontal: 5,
      overflow: 'hidden',
      borderTopLeftRadius: 6,
      borderBottomRightRadius: 6,
      color: c.onFill,
      fontSize: fontSizes.caption,
      fontWeight: '800',
      textAlign: 'center',
    },
    badgeKept: {
      backgroundColor: c.accentBright,
    },
    badgeLeft: {
      backgroundColor: c.scrimDark,
    },
    rowBlock: {
      paddingVertical: spacing.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.nightGlass,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    keep: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.minHitTarget,
    },
    checkbox: {
      width: CHECKBOX,
      height: CHECKBOX,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: c.mutedOnDark,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxOn: {
      borderColor: c.accentBright,
      backgroundColor: c.accentBright,
    },
    piece: {
      flexShrink: 1,
      color: c.onFill,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    pieceLeft: {
      color: c.mutedOnDark,
    },
    adjust: {
      minHeight: layout.minHitTarget,
      minWidth: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.sm,
      borderRadius: radii.pill,
    },
    adjustLabel: {
      color: c.onFill,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
  }),
);
