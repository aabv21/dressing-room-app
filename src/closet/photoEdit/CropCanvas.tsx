// A photo with its crop: eight handles, a crop area to drag and a pinch to zoom. Image in, rect out, so any
// screen can reuse it (docs/app.md#the-photo-editor-srcclosetphotoedit).
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { PixelRatio, StyleSheet, View, type AccessibilityActionEvent, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useI18n } from '../../i18n';
import { Checkerboard } from '../Checkerboard';
import { layout } from '../../ui/theme';
import { makeStyles } from '../../ui/useTheme';
import {
  CROP_HANDLES,
  cutOff,
  doubleTapView,
  fitFrame,
  handlePoint,
  handleSides,
  IDENTITY_VIEW,
  isFullRect,
  moveRect,
  nudgeHandle,
  pinchView,
  rectFromScreen,
  rectOnScreen,
  resizeRect,
  snapBox,
  visibleRect,
  type CropHandle,
  type CropRect,
  type Frame,
  type ViewTransform,
} from './cropRect';

const RESET_MS = 180;
const HIT = layout.minHitTarget;
const CORNER = 18;
const EDGE_LONG = 26;
const EDGE_SHORT = 6;
const EMPTY_FRAME: Frame = { left: 0, top: 0, width: 0, height: 0 };
const ACTIONS = [{ name: 'increment' }, { name: 'decrement' }] as const;
// Device pixels per point, read once: the crop's edges snap to it so the scrim panes meet without a seam.
const PIXEL_RATIO = PixelRatio.get();

type Shared = { rect: SharedValue<CropRect>; view: SharedValue<ViewTransform>; frame: SharedValue<Frame> };

const sameRect = (a: CropRect, b: CropRect): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

const percent = (fraction: number): number => Math.max(0, Math.round(fraction * 100));

function useHandleText(handle: CropHandle, rect: CropRect): { label: string; value: string } {
  const { t } = useI18n();
  const sides = cutOff(rect);
  const held = handleSides(handle);
  const parts: string[] = [];
  if (held.left) parts.push(t('photoEdit.cut.left', { amount: percent(sides.left) }));
  if (held.right) parts.push(t('photoEdit.cut.right', { amount: percent(sides.right) }));
  if (held.top) parts.push(t('photoEdit.cut.top', { amount: percent(sides.top) }));
  if (held.bottom) parts.push(t('photoEdit.cut.bottom', { amount: percent(sides.bottom) }));
  return { label: t(`photoEdit.handle.${handle}`), value: parts.join(', ') };
}

function Handle({
  handle,
  shared,
  rect,
  onCommit,
}: {
  handle: CropHandle;
  shared: Shared;
  rect: CropRect;
  onCommit: (next: CropRect) => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { label, value } = useHandleText(handle, rect);
  const start = useSharedValue<CropRect>(rect);
  const pan = usePanGesture({
    maxPointers: 1,
    testID: `crop-handle-${handle}`,
    onActivate: () => {
      start.set(shared.rect.get());
    },
    onUpdate: (event) => {
      const frame = shared.frame.get();
      const view = shared.view.get();
      shared.rect.set(
        resizeRect(
          start.get(),
          handle,
          event.translationX / (view.scale * frame.width),
          event.translationY / (view.scale * frame.height),
          visibleRect(view, frame),
        ),
      );
    },
    onDeactivate: () => {
      scheduleOnRN(onCommit, shared.rect.get());
    },
  });
  const position = useAnimatedStyle(() => {
    const point = handlePoint(snapBox(rectOnScreen(shared.rect.get(), shared.view.get(), shared.frame.get()), PIXEL_RATIO), handle);
    return { left: point.x - HIT / 2, top: point.y - HIT / 2 };
  });
  const held = handleSides(handle);
  const corner = (held.left || held.right) && (held.top || held.bottom);
  const vertical = !corner && (held.left || held.right);
  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[styles.hitBox, position]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: value }}
        accessibilityActions={ACTIONS}
        onAccessibilityAction={(event: AccessibilityActionEvent) => {
          const bounds = visibleRect(shared.view.get(), shared.frame.get());
          onCommit(nudgeHandle(rect, handle, event.nativeEvent.actionName === 'increment' ? 1 : -1, bounds));
        }}
      >
        <View style={corner ? styles.corner : vertical ? styles.edgeVertical : styles.edgeHorizontal} />
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * The photo at `uri` (`aspect`: width / height) fitted in the canvas, its crop `rect` drawn over it, on a
 * checkerboard when `transparent`. Controlled: `onChange` gets one rect per finished gesture or
 * accessibility step, never one per frame. A zoom keeps the crop's box on screen and crops what's under it.
 */
export function CropCanvas({
  uri,
  aspect,
  rect,
  onChange,
  transparent = false,
  testID,
}: {
  uri: string;
  aspect: number;
  rect: CropRect;
  onChange: (rect: CropRect) => void;
  transparent?: boolean;
  testID?: string;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const reduceMotion = useReducedMotion();
  const rectValue = useSharedValue<CropRect>(rect);
  const viewValue = useSharedValue<ViewTransform>(IDENTITY_VIEW);
  const frameValue = useSharedValue<Frame>(EMPTY_FRAME);
  const shared: Shared = { rect: rectValue, view: viewValue, frame: frameValue };
  const [container, setContainer] = useState<{ width: number; height: number } | null>(null);

  const moveStart = useSharedValue<CropRect>(rect);
  const move = usePanGesture({
    maxPointers: 1,
    testID: 'crop-area',
    onActivate: () => {
      moveStart.set(shared.rect.get());
    },
    onUpdate: (event) => {
      const frame = shared.frame.get();
      const view = shared.view.get();
      shared.rect.set(
        moveRect(
          moveStart.get(),
          event.translationX / (view.scale * frame.width),
          event.translationY / (view.scale * frame.height),
          visibleRect(view, frame),
        ),
      );
    },
    onDeactivate: () => {
      scheduleOnRN(onChange, shared.rect.get());
    },
  });

  const zoomStart = useSharedValue<ViewTransform>(IDENTITY_VIEW);
  const focalStart = useSharedValue({ x: 0, y: 0 });
  const boxStart = useSharedValue<Frame>(EMPTY_FRAME);
  const pinch = usePinchGesture({
    testID: 'crop-zoom',
    onActivate: (event) => {
      zoomStart.set(shared.view.get());
      focalStart.set({ x: event.focalX, y: event.focalY });
      boxStart.set(rectOnScreen(shared.rect.get(), shared.view.get(), shared.frame.get()));
    },
    onUpdate: (event) => {
      const frame = shared.frame.get();
      const view = pinchView(zoomStart.get(), focalStart.get(), { x: event.focalX, y: event.focalY }, event.scale, frame);
      shared.view.set(view);
      shared.rect.set(rectFromScreen(boxStart.get(), view, frame));
    },
    onDeactivate: () => {
      scheduleOnRN(onChange, shared.rect.get());
    },
  });
  // One finger's way to zoom (and back), for anyone who can't pinch.
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    testID: 'crop-double-tap',
    onActivate: (event) => {
      const frame = shared.frame.get();
      const box = rectOnScreen(shared.rect.get(), shared.view.get(), frame);
      const view = doubleTapView(shared.view.get(), { x: event.x, y: event.y }, frame);
      shared.view.set(view);
      shared.rect.set(rectFromScreen(box, view, frame));
      scheduleOnRN(onChange, shared.rect.get());
    },
  });
  const zoom = useSimultaneousGestures(pinch, doubleTap);

  // Declared before the effects below that write the shared values they read.
  const imageStyle = useAnimatedStyle(() => {
    const frame = shared.frame.get();
    const view = shared.view.get();
    return {
      left: frame.left,
      top: frame.top,
      width: frame.width,
      height: frame.height,
      transform: [{ translateX: view.x }, { translateY: view.y }, { scale: view.scale }],
    };
  });
  const cropStyle = useAnimatedStyle(() => snapBox(rectOnScreen(shared.rect.get(), shared.view.get(), shared.frame.get()), PIXEL_RATIO));
  const scrimTop = useAnimatedStyle(() => ({
    height: Math.max(0, snapBox(rectOnScreen(shared.rect.get(), shared.view.get(), shared.frame.get()), PIXEL_RATIO).top),
  }));
  const scrimBottom = useAnimatedStyle(() => {
    const box = snapBox(rectOnScreen(shared.rect.get(), shared.view.get(), shared.frame.get()), PIXEL_RATIO);
    return { top: box.top + box.height };
  });
  const scrimLeft = useAnimatedStyle(() => {
    const box = snapBox(rectOnScreen(shared.rect.get(), shared.view.get(), shared.frame.get()), PIXEL_RATIO);
    return { top: box.top, height: box.height, width: Math.max(0, box.left) };
  });
  const scrimRight = useAnimatedStyle(() => {
    const box = snapBox(rectOnScreen(shared.rect.get(), shared.view.get(), shared.frame.get()), PIXEL_RATIO);
    return { top: box.top, height: box.height, left: box.left + box.width };
  });

  useEffect(() => {
    // Inset by half a handle, so the handles on the photo's edges stay whole and touchable.
    if (container !== null) frameValue.set(fitFrame(container, aspect, HIT / 2));
  }, [container, aspect, frameValue]);

  // A rect from outside (a Reset, a screen-reader step) moves the crop there; a full rect also unzooms.
  useEffect(() => {
    if (sameRect(rectValue.get(), rect)) return;
    rectValue.set(reduceMotion ? rect : withTiming(rect, { duration: RESET_MS }));
    if (isFullRect(rect)) viewValue.set(reduceMotion ? IDENTITY_VIEW : withTiming(IDENTITY_VIEW, { duration: RESET_MS }));
  }, [rect, reduceMotion, rectValue, viewValue]);

  const onLayout = (event: LayoutChangeEvent): void => {
    const { width, height } = event.nativeEvent.layout;
    setContainer({ width, height });
  };

  return (
    <GestureDetector gesture={zoom}>
      <View style={styles.canvas} onLayout={onLayout} testID={testID}>
        <Animated.View style={[styles.imageLayer, imageStyle]}>
          {transparent ? <Checkerboard testID="crop-checkerboard" /> : null}
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit="fill"
            accessible
            accessibilityRole="image"
            accessibilityLabel={t('photoEdit.canvas')}
            accessibilityIgnoresInvertColors
          />
        </Animated.View>
        <Animated.View pointerEvents="none" style={[styles.scrim, styles.scrimTop, scrimTop]} />
        <Animated.View pointerEvents="none" style={[styles.scrim, styles.scrimBottom, scrimBottom]} />
        <Animated.View pointerEvents="none" style={[styles.scrim, styles.scrimLeft, scrimLeft]} />
        <Animated.View pointerEvents="none" style={[styles.scrim, styles.scrimRight, scrimRight]} />
        <GestureDetector gesture={move}>
          <Animated.View style={[styles.crop, cropStyle]} testID="crop-area">
            <View pointerEvents="none" style={[styles.third, styles.thirdV1]} />
            <View pointerEvents="none" style={[styles.third, styles.thirdV2]} />
            <View pointerEvents="none" style={[styles.third, styles.thirdH1]} />
            <View pointerEvents="none" style={[styles.third, styles.thirdH2]} />
          </Animated.View>
        </GestureDetector>
        {CROP_HANDLES.map((handle) => (
          <Handle key={handle} handle={handle} shared={shared} rect={rect} onCommit={onChange} />
        ))}
      </View>
    </GestureDetector>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    canvas: {
      flex: 1,
      overflow: 'hidden',
    },
    imageLayer: {
      position: 'absolute',
      transformOrigin: 'left top',
    },
    scrim: {
      position: 'absolute',
      backgroundColor: c.scrimDark,
    },
    scrimTop: {
      top: 0,
      left: 0,
      right: 0,
    },
    scrimBottom: {
      bottom: 0,
      left: 0,
      right: 0,
    },
    scrimLeft: {
      left: 0,
    },
    scrimRight: {
      right: 0,
    },
    crop: {
      position: 'absolute',
      borderWidth: 2,
      borderColor: c.onFill,
    },
    third: {
      position: 'absolute',
      backgroundColor: c.nightGlass,
    },
    thirdV1: { left: '33.33%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
    thirdV2: { left: '66.67%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
    thirdH1: { top: '33.33%', left: 0, right: 0, height: StyleSheet.hairlineWidth },
    thirdH2: { top: '66.67%', left: 0, right: 0, height: StyleSheet.hairlineWidth },
    hitBox: {
      position: 'absolute',
      width: HIT,
      height: HIT,
      alignItems: 'center',
      justifyContent: 'center',
    },
    corner: {
      width: CORNER,
      height: CORNER,
      borderRadius: CORNER / 2,
      borderWidth: 2,
      borderColor: c.night,
      backgroundColor: c.onFill,
    },
    edgeHorizontal: {
      width: EDGE_LONG,
      height: EDGE_SHORT,
      borderRadius: EDGE_SHORT / 2,
      backgroundColor: c.onFill,
    },
    edgeVertical: {
      width: EDGE_SHORT,
      height: EDGE_LONG,
      borderRadius: EDGE_SHORT / 2,
      backgroundColor: c.onFill,
    },
  }),
);
