// Box calibration for `detect-garments`: labeled boxes against the function's answers, scored by overlap
// (IoU) and category. The workflow: docs/owner-runbook.md#6-calibration; the math: docs/ai.md#calibrating-the-boxes.

import { GARMENT_CATEGORIES, type GarmentCategory } from '../supabase/functions/_shared/catalog.ts';
import { BOX_SCALE, type Box, boxIoU, type DetectedGarment } from '../supabase/functions/_shared/detection.ts';
import { CONFIDENCE_LEVELS } from '../supabase/functions/_shared/extraction.ts';
import { isRecord } from '../supabase/functions/_shared/guards.ts';
import { fetchWithDeadline } from '../supabase/functions/_shared/http.ts';

/** A found box overlapping a labeled one at least this much is the same piece (the usual detection bar). */
export const MATCH_IOU = 0.5;
/** Each call waits for Claude: the app's own function timeout. */
const CALL_TIMEOUT_MS = 45_000;

export type LabeledBox = { category: GarmentCategory; box: Box };
/** One photo in a labels file; `photo` is relative to that file. */
export type DetectLabel = { id: string; photo: string; boxes: LabeledBox[] };
export type DetectAnswers = Map<string, DetectedGarment[]>;

type Malformed<E extends string> = { error: E; detail: string };

/** Four integers in 0–1000 with x0 < x1 and y0 < y1, or null. */
function boxFrom(value: unknown): Box | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const numbers = value as unknown[];
  if (!numbers.every((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= BOX_SCALE)) return null;
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = numbers;
  return x0 < x1 && y0 < y1 ? [x0, y0, x1, y1] : null;
}

const categoryOf = (value: unknown): GarmentCategory | undefined => GARMENT_CATEGORIES.find((category) => category === value);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** A labels file: a JSON array of photos with a unique `id`, a `photo` path and their `boxes`. */
export function parseDetectLabels(text: string): { entries: DetectLabel[] } | Malformed<'malformed_labels'> {
  const fail = (detail: string): Malformed<'malformed_labels'> => ({ error: 'malformed_labels', detail });
  const parsed = parseJson(text);
  if (parsed === undefined) return fail('the labels file is not valid JSON');
  if (!Array.isArray(parsed)) return fail('the labels file must be a JSON array of photos');
  const entries: DetectLabel[] = [];
  const seen = new Set<string>();
  for (const [index, item] of (parsed as unknown[]).entries()) {
    if (!isRecord(item) || typeof item.id !== 'string' || item.id === '') return fail(`entry ${String(index + 1)} has no id`);
    if (seen.has(item.id)) return fail(`entry ${String(index + 1)} repeats the id ${item.id}`);
    seen.add(item.id);
    if (typeof item.photo !== 'string' || item.photo === '') return fail(`${item.id} has no photo`);
    if (!Array.isArray(item.boxes)) return fail(`${item.id} has no boxes list`);
    const boxes: LabeledBox[] = [];
    for (const [at, value] of (item.boxes as unknown[]).entries()) {
      const category = isRecord(value) ? categoryOf(value.category) : undefined;
      const box = isRecord(value) ? boxFrom(value.box) : null;
      if (category === undefined || box === null) {
        return fail(`${item.id} box ${String(at + 1)} must be a catalog category and [x0, y0, x1, y1] in 0–1000 with x0 < x1 and y0 < y1`);
      }
      boxes.push({ category, box });
    }
    entries.push({ id: item.id, photo: item.photo, boxes });
  }
  return { entries };
}

function garmentFrom(value: unknown): DetectedGarment | null {
  if (!isRecord(value)) return null;
  const category = categoryOf(value.category);
  const box = boxFrom(value.box);
  const confidence = CONFIDENCE_LEVELS.find((level) => level === value.confidence);
  return category === undefined || box === null || confidence === undefined ? null : { category, box, confidence };
}

/** The function's boxes as `detect-garments` answers them; null for anything else. */
function garmentsFrom(value: unknown): DetectedGarment[] | null {
  if (!Array.isArray(value)) return null;
  const garments = (value as unknown[]).map(garmentFrom);
  return garments.every((garment): garment is DetectedGarment => garment !== null) ? garments : null;
}

/** An answers file: a JSON object from photo id to the boxes the function found. */
export function parseDetectAnswers(text: string): { answers: DetectAnswers } | Malformed<'malformed_answers'> {
  const fail = (detail: string): Malformed<'malformed_answers'> => ({ error: 'malformed_answers', detail });
  const parsed = parseJson(text);
  if (!isRecord(parsed)) return fail('the answers file must be a JSON object from photo id to found boxes');
  const answers: DetectAnswers = new Map();
  for (const [id, value] of Object.entries(parsed)) {
    const garments = garmentsFrom(value);
    if (garments === null) return fail(`${id}'s answer isn't a list of found boxes`);
    answers.set(id, garments);
  }
  return { answers };
}

export function answersToJson(answers: DetectAnswers): Record<string, DetectedGarment[]> {
  return Object.fromEntries(answers);
}

export type BoxMatch = { labeled: number; found: number; iou: number };

/** Pairs labeled and found boxes one to one, the largest overlap first, each at least `threshold`. */
export function matchBoxes(labeled: readonly LabeledBox[], found: readonly DetectedGarment[], threshold: number = MATCH_IOU): BoxMatch[] {
  const candidates: BoxMatch[] = [];
  labeled.forEach((label, l) => {
    found.forEach((garment, f) => {
      const iou = boxIoU(label.box, garment.box);
      if (iou >= threshold) candidates.push({ labeled: l, found: f, iou });
    });
  });
  candidates.sort((a, b) => b.iou - a.iou || a.labeled - b.labeled || a.found - b.found);
  const usedLabels = new Set<number>();
  const usedFound = new Set<number>();
  const pairs: BoxMatch[] = [];
  for (const candidate of candidates) {
    if (usedLabels.has(candidate.labeled) || usedFound.has(candidate.found)) continue;
    usedLabels.add(candidate.labeled);
    usedFound.add(candidate.found);
    pairs.push(candidate);
  }
  return pairs.sort((a, b) => a.labeled - b.labeled);
}

export type PhotoScore = { id: string; labeled: number; found: number; matched: number; categoryHits: number; meanIoU: number | null };

export type DetectReport = {
  photos: PhotoScore[];
  totals: {
    labeled: number;
    found: number;
    matched: number;
    categoryHits: number;
    /** Matched over found: how many boxes are real pieces. Null when nothing was found. */
    precision: number | null;
    /** Matched over labeled: how many pieces were found. Null with no labeled piece. */
    recall: number | null;
    meanIoU: number | null;
    /** Category hits over matched boxes. */
    categoryAccuracy: number | null;
  };
};

const ratio = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole);
const mean = (values: readonly number[]): number | null => (values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length);

/** Each labeled photo against its answer; a photo without one is listed instead. */
export function scoreDetections(entries: readonly DetectLabel[], answers: DetectAnswers): DetectReport | { error: 'missing_answers'; ids: string[] } {
  const missing = entries.filter((entry) => !answers.has(entry.id)).map((entry) => entry.id);
  if (missing.length > 0) return { error: 'missing_answers', ids: missing };
  const overlaps: number[] = [];
  const photos = entries.map((entry): PhotoScore => {
    const found = answers.get(entry.id) ?? [];
    const pairs = matchBoxes(entry.boxes, found);
    overlaps.push(...pairs.map((pair) => pair.iou));
    const categoryHits = pairs.filter((pair) => entry.boxes[pair.labeled]?.category === found[pair.found]?.category).length;
    return { id: entry.id, labeled: entry.boxes.length, found: found.length, matched: pairs.length, categoryHits, meanIoU: mean(pairs.map((pair) => pair.iou)) };
  });
  const sum = (pick: (photo: PhotoScore) => number): number => photos.reduce((total, photo) => total + pick(photo), 0);
  const totals = {
    labeled: sum((photo) => photo.labeled),
    found: sum((photo) => photo.found),
    matched: sum((photo) => photo.matched),
    categoryHits: sum((photo) => photo.categoryHits),
  };
  return {
    photos,
    totals: {
      ...totals,
      precision: ratio(totals.matched, totals.found),
      recall: ratio(totals.matched, totals.labeled),
      meanIoU: mean(overlaps),
      categoryAccuracy: ratio(totals.categoryHits, totals.matched),
    },
  };
}

const formatRatio = (value: number | null): string => (value === null ? 'n/a' : value.toFixed(2));

export function formatDetectReport(report: DetectReport): string {
  const { totals } = report;
  const rows = report.photos.map(
    (photo) =>
      `| ${photo.id} | ${String(photo.labeled)} | ${String(photo.found)} | ${String(photo.matched)} | ${formatRatio(photo.meanIoU)} | ${String(photo.categoryHits)} of ${String(photo.matched)} |`,
  );
  return [
    '# Box calibration',
    '',
    `A found box matches a labeled piece when they overlap at least ${MATCH_IOU.toFixed(1)} (intersection over union).`,
    '',
    '| Photo | Labeled | Found | Matched | Mean overlap | Category hits |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    `Precision ${formatRatio(totals.precision)} (${String(totals.matched)} of ${String(totals.found)} found boxes match a labeled piece), ` +
      `recall ${formatRatio(totals.recall)} (${String(totals.matched)} of ${String(totals.labeled)} labeled pieces found), ` +
      `mean overlap ${formatRatio(totals.meanIoU)}, category hits ${String(totals.categoryHits)} of ${String(totals.matched)}.`,
    '',
  ].join('\n');
}

/** `pnpm calibrate detect-eval`'s whole run on two files' text: exit 0 with the report, 2 without enough data, 1 when malformed. */
export function runDetectEval(labelsText: string, answersText: string): { code: number; stdout: string; stderr: string } {
  const labels = parseDetectLabels(labelsText);
  if ('error' in labels) return { code: 1, stdout: '', stderr: `Malformed labels file: ${labels.detail}.\n` };
  const answers = parseDetectAnswers(answersText);
  if ('error' in answers) return { code: 1, stdout: '', stderr: `Malformed answers file: ${answers.detail}.\n` };
  if (labels.entries.length === 0) return { code: 2, stdout: '', stderr: 'Not enough data: the labels file has no photo.\n' };
  const report = scoreDetections(labels.entries, answers.answers);
  if ('error' in report) {
    return { code: 2, stdout: '', stderr: `Missing answers: ${report.ids.join(', ')}. Run \`pnpm calibrate detect-collect\` first.\n` };
  }
  return { code: 0, stdout: formatDetectReport(report), stderr: '' };
}

/**
 * Asks `detect` for each labeled photo without a saved answer, in order; a null answer is listed as failed
 * (asked again next run), and the day's quota running out stops the run, keeping what came back.
 */
export async function collectDetections(
  entries: readonly DetectLabel[],
  saved: DetectAnswers,
  detect: (entry: DetectLabel) => Promise<DetectedGarment[] | 'over_quota' | null>,
): Promise<{ answers: DetectAnswers; added: string[]; failed: string[]; overQuota: boolean }> {
  const answers: DetectAnswers = new Map(saved);
  const added: string[] = [];
  const failed: string[] = [];
  for (const entry of entries) {
    if (answers.has(entry.id)) continue;
    const answer = await detect(entry);
    if (answer === 'over_quota') return { answers, added, failed, overQuota: true };
    if (answer === null) {
      failed.push(entry.id);
      continue;
    }
    answers.set(entry.id, answer);
    added.push(entry.id);
  }
  return { answers, added, failed, overQuota: false };
}

type ProjectEnv = { supabaseUrl: string; anonKey: string };

const base = (env: ProjectEnv): string => env.supabaseUrl.replace(/\/+$/, '');

/** The access token of a password sign-in (a tester account); throws with the status, never the credentials. */
export async function signInWithPassword(fetchFn: typeof fetch, env: ProjectEnv, email: string, password: string): Promise<string> {
  const response = await fetchWithDeadline(
    fetchFn,
    `${base(env)}/auth/v1/token?grant_type=password`,
    { method: 'POST', headers: { apikey: env.anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) },
    CALL_TIMEOUT_MS,
  );
  const body = response.ok ? ((await response.json()) as unknown) : null;
  if (!isRecord(body) || typeof body.access_token !== 'string') throw new Error(`sign-in failed (HTTP ${String(response.status)})`);
  return body.access_token;
}

/** One photo (base64 WebP) through `detect-garments` as the user: its boxes, `over_quota` on a 429, else null. */
export async function detectWithFunction(
  fetchFn: typeof fetch,
  env: ProjectEnv,
  token: string,
  image: string,
  date: string,
): Promise<DetectedGarment[] | 'over_quota' | null> {
  try {
    const response = await fetchWithDeadline(
      fetchFn,
      `${base(env)}/functions/v1/detect-garments`,
      {
        method: 'POST',
        headers: { apikey: env.anonKey, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ image, mediaType: 'image/webp', date }),
      },
      CALL_TIMEOUT_MS,
    );
    if (response.status === 429) return 'over_quota';
    if (!response.ok) return null;
    const body = (await response.json()) as unknown;
    return isRecord(body) ? garmentsFrom(body.garments) : null;
  } catch {
    return null;
  }
}
