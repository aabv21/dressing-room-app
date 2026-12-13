// `detect-garments`' call (docs/api.md#detect-garments): the photo as a WebP, the answer checked with
// `isDetectGarmentsResponse`, errors mapped like the outfit functions' (`AiError`).
import type { SupabaseClient } from '@supabase/supabase-js';

import { isRecord } from '../../../supabase/functions/_shared/guards.ts';
import type { DetectGarmentsResponse } from '../../../supabase/functions/detect-garments/handler.ts';
import type { Database } from '../../lib/database.types';
import { supabase } from '../../lib/supabase';
import { type AiOutcome, invoke } from '../../outfits/aiClient';
import { GARMENT_CATEGORIES } from '../catalog';
import { MAX_BOXES } from './boxes';

export type { DetectGarmentsResponse } from '../../../supabase/functions/detect-garments/handler.ts';

type Client = SupabaseClient<Database>;

const CONFIDENCES: readonly unknown[] = ['high', 'medium', 'low'];
const inRange = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 1000;

function isBox(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(inRange)) return false;
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = value;
  return x0 < x1 && y0 < y1;
}

/** An answer this app version can draw: at most 8 boxes, each a catalog category in 0–1000. */
export function isDetectGarmentsResponse(value: unknown): value is DetectGarmentsResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.garments) &&
    value.garments.length <= MAX_BOXES &&
    value.garments.every(
      (garment: unknown) =>
        isRecord(garment) &&
        GARMENT_CATEGORIES.some((category) => category === garment.category) &&
        isBox(garment.box) &&
        CONFIDENCES.includes(garment.confidence),
    )
  );
}

/** `image` is `prepareDetectionPhoto`'s base64 WebP; `date` the local day the quota counts on. */
export function detectGarments(input: { image: string; date: string }, client: Client = supabase): Promise<AiOutcome<DetectGarmentsResponse>> {
  return invoke('detect-garments', { image: input.image, mediaType: 'image/webp', date: input.date }, isDetectGarmentsResponse, client);
}
