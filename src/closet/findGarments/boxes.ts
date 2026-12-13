// The boxes of "Several from one photo": what the function found, as padded fractions of the photo, and the
// boxes a user draws (docs/app.md#several-from-one-photo-srcclosetfindgarments).
import type { Box, DetectedGarment, DetectionConfidence } from '../../../supabase/functions/_shared/detection.ts';
import type { GarmentCategory } from '../catalog';
import type { CropRect } from '../photoEdit/cropRect';

/** What one photo can become at once: the function's own cap, so drawn boxes can't run past it either. */
export const MAX_BOXES = 8;
/** Claude's boxes hug the piece; a little room keeps a sleeve or a heel inside the crop. */
export const BOX_PADDING = 0.06;

export type FoundBox = {
  id: string;
  rect: CropRect;
  /** Null for a box the user drew. */
  category: GarmentCategory | null;
  confidence: DetectionConfidence | null;
  keep: boolean;
  /** Off by default: on a worn piece the cut-out finds the person, not the garment. */
  cutOut: boolean;
};

export type Where = `${'top' | 'middle' | 'bottom'}.${'left' | 'center' | 'right'}`;

const SCALE = 1000;
const clampUnit = (value: number): number => Math.min(1, Math.max(0, value));

export function boxToRect(box: Box): CropRect {
  const [x0, y0, x1, y1] = box;
  return { x: x0 / SCALE, y: y0 / SCALE, width: (x1 - x0) / SCALE, height: (y1 - y0) / SCALE };
}

/** Each side moves out by `pad` of the box's own width or height, never past the photo. */
export function padRect(rect: CropRect, pad: number = BOX_PADDING): CropRect {
  const left = clampUnit(rect.x - pad * rect.width);
  const top = clampUnit(rect.y - pad * rect.height);
  const right = clampUnit(rect.x + rect.width + pad * rect.width);
  const bottom = clampUnit(rect.y + rect.height + pad * rect.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** In the function's order (top to bottom), padded, so the box drawn is the crop made. */
export function boxesFromDetection(garments: readonly DetectedGarment[]): FoundBox[] {
  return garments.map((garment, index) => ({
    id: `d${String(index + 1)}`,
    rect: padRect(boxToRect(garment.box)),
    category: garment.category,
    confidence: garment.confidence,
    keep: garment.confidence !== 'low',
    cutOut: false,
  }));
}

/** The `n`th box the user adds: the middle quarter of the photo, to drag onto a piece. */
export function manualBox(n: number): FoundBox {
  return { id: `m${String(n)}`, rect: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, category: null, confidence: null, keep: true, cutOut: false };
}

/** The third of the photo the box's centre falls in, across and down, for a screen reader. */
export function whereOf(rect: CropRect): Where {
  const third = (centre: number): 0 | 1 | 2 => (centre < 1 / 3 ? 0 : centre < 2 / 3 ? 1 : 2);
  const rows = ['top', 'middle', 'bottom'] as const;
  const columns = ['left', 'center', 'right'] as const;
  return `${rows[third(rect.y + rect.height / 2)]}.${columns[third(rect.x + rect.width / 2)]}`;
}
