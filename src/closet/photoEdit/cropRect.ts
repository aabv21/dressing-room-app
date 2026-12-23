// The crop's geometry: a rect in fractions of the image, and the zoomed view it's drawn through. Worklets,
// since the crop canvas's gestures call them on the UI thread (docs/app.md#the-photo-editor-srcclosetphotoedit).

/** A crop in fractions of the image's width and height (0–1), so it holds at any decode size. */
export type CropRect = { x: number; y: number; width: number; height: number };

export type CropHandle = 'topLeft' | 'top' | 'topRight' | 'right' | 'bottomRight' | 'bottom' | 'bottomLeft' | 'left';

export const CROP_HANDLES: readonly CropHandle[] = ['topLeft', 'top', 'topRight', 'right', 'bottomRight', 'bottom', 'bottomLeft', 'left'];

export const FULL_RECT: CropRect = { x: 0, y: 0, width: 1, height: 1 };
/** The smallest crop, per side, so the handles never collapse onto each other. */
export const MIN_CROP = 0.1;
/** How far one accessibility increment or decrement moves a handle. */
export const NUDGE_STEP = 0.05;
export const MAX_ZOOM = 4;
/** The crop keeps up to the pixels the cut-out reads (garment-cutout decodes at most 2048 px). */
export const CROP_TARGET = 2048;
/**
 * The JS fallback's decode bound (a build without the native crop): a small crop asks for a larger decode,
 * never past this, but Glide's quality rounding can still decode up to twice it per side before scaling.
 */
export const MAX_CROP_DECODE = 4096;

/** A box in canvas points. */
export type Frame = { left: number; top: number; width: number; height: number };

/** How the photo is zoomed: a point at `local` in the photo's frame sits at frame origin + (x, y) + scale × local. */
export type ViewTransform = { scale: number; x: number; y: number };

export const IDENTITY_VIEW: ViewTransform = { scale: 1, x: 0, y: 0 };

function clamp(value: number, min: number, max: number): number {
  'worklet';
  return Math.min(max, Math.max(min, value));
}

/** The sides of the crop a handle moves: a corner two, an edge one. */
export function handleSides(handle: CropHandle): { left: boolean; right: boolean; top: boolean; bottom: boolean } {
  'worklet';
  return {
    left: handle === 'topLeft' || handle === 'left' || handle === 'bottomLeft',
    right: handle === 'topRight' || handle === 'right' || handle === 'bottomRight',
    top: handle === 'topLeft' || handle === 'top' || handle === 'topRight',
    bottom: handle === 'bottomLeft' || handle === 'bottom' || handle === 'bottomRight',
  };
}

/**
 * Moves the handle's edges by (dx, dy), keeping the opposite edges, `bounds` (the photo, or the part of it
 * a zoom shows) and `MIN_CROP` of those bounds, or the box's own size when it starts smaller (a detected
 * watch), so the first drag never makes it jump.
 */
export function resizeRect(start: CropRect, handle: CropHandle, dx: number, dy: number, bounds: CropRect = FULL_RECT): CropRect {
  'worklet';
  const sides = handleSides(handle);
  const minWidth = Math.min(MIN_CROP * bounds.width, start.width);
  const minHeight = Math.min(MIN_CROP * bounds.height, start.height);
  let left = start.x;
  let right = start.x + start.width;
  let top = start.y;
  let bottom = start.y + start.height;
  if (sides.left) left = clamp(left + dx, bounds.x, right - minWidth);
  if (sides.right) right = clamp(right + dx, left + minWidth, bounds.x + bounds.width);
  if (sides.top) top = clamp(top + dy, bounds.y, bottom - minHeight);
  if (sides.bottom) bottom = clamp(bottom + dy, top + minHeight, bounds.y + bounds.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function moveRect(start: CropRect, dx: number, dy: number, bounds: CropRect = FULL_RECT): CropRect {
  'worklet';
  return {
    x: clamp(start.x + dx, bounds.x, bounds.x + bounds.width - start.width),
    y: clamp(start.y + dy, bounds.y, bounds.y + bounds.height - start.height),
    width: start.width,
    height: start.height,
  };
}

/** One accessibility step: 1 cuts `NUDGE_STEP` more on the handle's sides, -1 less. */
export function nudgeHandle(rect: CropRect, handle: CropHandle, direction: 1 | -1, bounds: CropRect = FULL_RECT): CropRect {
  'worklet';
  const sides = handleSides(handle);
  const step = NUDGE_STEP * direction;
  const dx = sides.left ? step : sides.right ? -step : 0;
  const dy = sides.top ? step : sides.bottom ? -step : 0;
  return resizeRect(rect, handle, dx, dy, bounds);
}

/** What each side loses, as fractions of the image. */
export function cutOff(rect: CropRect): { left: number; top: number; right: number; bottom: number } {
  'worklet';
  return { left: rect.x, top: rect.y, right: 1 - rect.x - rect.width, bottom: 1 - rect.y - rect.height };
}

export function isFullRect(rect: CropRect): boolean {
  'worklet';
  const sides = cutOff(rect);
  return Math.max(sides.left, sides.top, sides.right, sides.bottom) < 0.002;
}

/**
 * Whole pixels with `origin + size` inside the bitmap and a size of at least 1: Android's crop only
 * checks origin and size apart, and `Bitmap.createBitmap` throws past the edge.
 */
export function toPixelRect(rect: CropRect, width: number, height: number): { originX: number; originY: number; width: number; height: number } {
  'worklet';
  const originX = clamp(Math.round(rect.x * width), 0, width - 1);
  const originY = clamp(Math.round(rect.y * height), 0, height - 1);
  const right = clamp(Math.round((rect.x + rect.width) * width), originX + 1, width);
  const bottom = clamp(Math.round((rect.y + rect.height) * height), originY + 1, height);
  return { originX, originY, width: right - originX, height: bottom - originY };
}

/**
 * The photo's frame when it's fitted (contain) and centered in `container`, `inset` points clear of every
 * edge (room for the handles); `aspect` is width / height.
 */
export function fitFrame(container: { width: number; height: number }, aspect: number, inset = 0): Frame {
  'worklet';
  const room = { width: Math.max(0, container.width - 2 * inset), height: Math.max(0, container.height - 2 * inset) };
  const width = Math.min(room.width, room.height * aspect);
  const height = width / aspect;
  return { left: (container.width - width) / 2, top: (container.height - height) / 2, width, height };
}

/** Zoom between the whole photo and `MAX_ZOOM`, with the photo always covering its frame. */
export function clampView(view: ViewTransform, frame: Frame): ViewTransform {
  'worklet';
  const scale = clamp(view.scale, 1, MAX_ZOOM);
  return {
    scale,
    x: clamp(view.x, frame.width * (1 - scale), 0),
    y: clamp(view.y, frame.height * (1 - scale), 0),
  };
}

/**
 * A pinch: the photo point under the starting focal stays under the current one, so moving both fingers
 * pans while they zoom.
 */
export function pinchView(
  start: ViewTransform,
  startFocal: { x: number; y: number },
  focal: { x: number; y: number },
  scaleFactor: number,
  frame: Frame,
): ViewTransform {
  'worklet';
  const scale = clamp(start.scale * scaleFactor, 1, MAX_ZOOM);
  const localX = (startFocal.x - frame.left - start.x) / start.scale;
  const localY = (startFocal.y - frame.top - start.y) / start.scale;
  return clampView({ scale, x: focal.x - frame.left - scale * localX, y: focal.y - frame.top - scale * localY }, frame);
}

/** The part of the photo the zoomed view shows inside its frame, in fractions of the photo. */
export function visibleRect(view: ViewTransform, frame: Frame): CropRect {
  'worklet';
  const x = clamp(-view.x / (view.scale * frame.width), 0, 1);
  const y = clamp(-view.y / (view.scale * frame.height), 0, 1);
  return { x, y, width: Math.min(1 / view.scale, 1 - x), height: Math.min(1 / view.scale, 1 - y) };
}

/**
 * A box in canvas points as a crop of the photo, through the zoom, clipped to the photo. A zoom or pan keeps
 * the crop's box where it is on screen and recomputes the crop under it, so the handles never leave the canvas.
 */
export function rectFromScreen(box: Frame, view: ViewTransform, frame: Frame): CropRect {
  'worklet';
  const toX = (px: number): number => clamp((px - frame.left - view.x) / (view.scale * frame.width), 0, 1);
  const toY = (py: number): number => clamp((py - frame.top - view.y) / (view.scale * frame.height), 0, 1);
  const left = toX(box.left);
  const top = toY(box.top);
  return { x: left, y: top, width: toX(box.left + box.width) - left, height: toY(box.top + box.height) - top };
}

/** A double tap: 2× around the tap, or back to the whole photo when zoomed (the one-finger way to zoom). */
export function doubleTapView(view: ViewTransform, point: { x: number; y: number }, frame: Frame): ViewTransform {
  'worklet';
  return view.scale > 1 ? IDENTITY_VIEW : pinchView(view, point, point, 2, frame);
}

/** The box with every edge on a device pixel (`ratio` pixels a point), so panes that share an edge meet exactly. */
export function snapBox(box: Frame, ratio: number): Frame {
  'worklet';
  const snap = (value: number): number => Math.round(value * ratio) / ratio;
  const left = snap(box.left);
  const top = snap(box.top);
  return { left, top, width: snap(box.left + box.width) - left, height: snap(box.top + box.height) - top };
}

/** The crop in canvas points, through the zoom. */
export function rectOnScreen(rect: CropRect, view: ViewTransform, frame: Frame): Frame {
  'worklet';
  return {
    left: frame.left + view.x + view.scale * rect.x * frame.width,
    top: frame.top + view.y + view.scale * rect.y * frame.height,
    width: view.scale * rect.width * frame.width,
    height: view.scale * rect.height * frame.height,
  };
}

/** Where a handle sits on the crop's on-screen box: a corner, or an edge's middle. */
export function handlePoint(box: Frame, handle: CropHandle): { x: number; y: number } {
  'worklet';
  const sides = handleSides(handle);
  const x = sides.left ? box.left : sides.right ? box.left + box.width : box.left + box.width / 2;
  const y = sides.top ? box.top : sides.bottom ? box.top + box.height : box.top + box.height / 2;
  return { x, y };
}

/**
 * The longest side to decode the photo at so the crop keeps up to `CROP_TARGET` px, between that and
 * `MAX_CROP_DECODE`; `aspect` is the photo's width / height.
 */
export function cropDecodeSide(rect: CropRect, aspect: number): number {
  'worklet';
  const share = Math.max(rect.width * aspect, rect.height) / Math.max(aspect, 1);
  return clamp(Math.ceil(CROP_TARGET / share), CROP_TARGET, MAX_CROP_DECODE);
}
