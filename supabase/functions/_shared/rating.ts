// Outfit rating with Jev: the state, request, parser, composite score and template reasons
// (docs/ai.md#outfit-rating). The state carries buckets and enum values only, never measurements.

import {
  type AgeGroup,
  type BodyType,
  type ClothingType,
  type GarmentCategory,
  type GarmentColor,
  type GarmentFit,
  type GarmentPattern,
  type Occasion,
  type Season,
  type Slot,
  slotOf,
  SLOTS,
  type Style,
} from './catalog.ts';
import type { ProfileRow } from './closetData.ts';
import type { JevEnv } from './env.ts';
import { isRecord } from './guards.ts';
import { type RuleGarment, seededShuffle } from './outfitRules.ts';
import { runJev } from './providers.ts';
import type { WeatherSummary } from './weather.ts';

type FetchFn = typeof fetch;

export const JEV_MODEL = 'jev-latest';

export const RATING_DIMENSIONS = [
  'color_harmony',
  'pattern_mix',
  'formality_coherence',
  'silhouette_balance',
  'body_flattery',
  'weather_fit',
  'occasion_fit',
  'style_match',
] as const;

export type RatingDimension = (typeof RATING_DIMENSIONS)[number];

export const HARD_FAILURES = ['inappropriate_for_occasion', 'unsafe_for_weather'] as const;

export type HardFailure = (typeof HARD_FAILURES)[number];

export const WEAKEST_PIECE = 'weakest_piece';
export const NO_WEAK_PIECE = 'none';

/** How the per-dimension confidences become one: the weighted mean, or the minimum over dimensions. */
export type ConfidenceAggregate = 'mean' | 'min';

export type RatingBands = { readonly great: number; readonly good: number; readonly fair: number };

export type RatingConfig = {
  readonly weights: Readonly<Record<RatingDimension, number>>;
  readonly hardFailureThreshold: number;
  readonly hardFailureCap: number;
  readonly swapBelow: number;
  readonly swapMinGain: number;
  readonly bands: RatingBands;
  readonly confidenceAggregate: ConfidenceAggregate;
};

export const RATING_CONFIG = {
  weights: {
    color_harmony: 0.2,
    pattern_mix: 0.1,
    formality_coherence: 0.15,
    silhouette_balance: 0.1,
    body_flattery: 0.1,
    weather_fit: 0.15,
    occasion_fit: 0.15,
    style_match: 0.05,
  } satisfies Record<RatingDimension, number>,
  hardFailureThreshold: 0.7,
  hardFailureCap: 40,
  swapBelow: 70,
  swapMinGain: 5,
  bands: { great: 85, good: 70, fair: 50 },
  confidenceAggregate: 'mean',
} as const satisfies RatingConfig;

export type RatingLabel = 'great' | 'good' | 'fair' | 'poor';

export type HeightBucket = 'short' | 'medium' | 'tall';

export type RatingPiece = {
  slot: Slot;
  category: GarmentCategory;
  colors: GarmentColor[];
  pattern: GarmentPattern | null;
  formality: number | null;
  fit: GarmentFit | null;
};

/** Everything Jev (or the fallback) sees. Buckets and enum values only; no ids, names or measurements. */
export type RatingState = {
  user: {
    clothing_type: ClothingType | null;
    body_type: BodyType | null;
    height_bucket: HeightBucket | null;
    age_group: AgeGroup | null;
    styles: Style[];
  };
  context: { occasion: Occasion | null; weather: WeatherSummary | null; season: Season | null };
  outfit: RatingPiece[];
};

export type DimensionScores = Record<RatingDimension, { normalized: number; confidence: number }>;

export type RatingAnswers = {
  dims: DimensionScores;
  /** The OR of `hardFailures`, which is what `composeRating` takes. */
  hardFailure: boolean;
  hardFailures: Record<HardFailure, boolean>;
  weakestSlot: Slot | null;
};

export type RatingReason = { key: string; tone: 'good' | 'warn'; params?: Record<string, string> };

/** The cut points of the height bucket; `everything` and an unknown clothing type use the feminine ones. */
export function heightBucket(cm: number | null, clothingType: ClothingType | null): HeightBucket | null {
  if (cm === null) return null;
  const [shortBelow, mediumUpTo] = clothingType === 'masculine' ? [170, 183] : [158, 172];
  if (cm < shortBelow) return 'short';
  if (cm <= mediumUpTo) return 'medium';
  return 'tall';
}

type ScoreQuestion = { type: 'score'; instructions: string; criteria: readonly string[] };

/** The Score questions: English instructions and situational levels, worst (index 0) first. */
export const SCORE_QUESTIONS: Record<RatingDimension, ScoreQuestion> = {
  color_harmony: {
    type: 'score',
    instructions: 'How well do the colors of the pieces in `outfit` work together?',
    criteria: [
      'At least two colors clash outright, such as competing bright colors or tones that fight each other',
      'Nothing clashes outright, but the colors look unrelated, as if each piece was picked on its own',
      'The colors sit together safely, such as all neutrals or one color repeated, without a clear idea behind them',
      'The colors were clearly chosen together: a tonal palette, complementary colors, or neutrals with one accent that ties the pieces together',
    ],
  },
  pattern_mix: {
    type: 'score',
    instructions: 'How well do the patterns of the pieces in `outfit` combine?',
    criteria: [
      'Several busy patterns compete, such as florals with checks and stripes',
      'Two patterns are combined without a shared color or a difference in scale, so they fight for attention',
      'All pieces are solid, one patterned piece is balanced by plain pieces, or the patterns share a color and differ in scale',
    ],
  },
  formality_coherence: {
    type: 'score',
    instructions:
      'Do the pieces in `outfit` belong to the same level of formality? `formality` runs from 1 (very casual) to 5 (formal).',
    criteria: [
      'Pieces from opposite ends of formality are mixed, such as a tailored blazer with gym shorts or heels with sweatpants',
      'One piece is clearly more formal or more casual than the rest and looks out of place',
      'The pieces are close in formality, with a small gap that reads as relaxed rather than wrong',
      'Every piece sits at the same level of formality',
    ],
  },
  silhouette_balance: {
    type: 'score',
    instructions: 'How balanced are the proportions of the outfit, given each piece\'s category and `fit`?',
    criteria: [
      'The proportions fight each other, such as oversized pieces on top and bottom that swallow the body',
      'The proportions are off in one place, such as a top whose length or volume overwhelms the bottom',
      'The proportions are acceptable but nothing gives the outfit a shape',
      'Volume and fit are balanced, such as a loose piece paired with a fitted one, giving the outfit a clear shape',
    ],
  },
  body_flattery: {
    type: 'score',
    instructions:
      'How well do the cuts in `outfit` suit the user\'s `body_type` and `height_bucket`? When both are null, the body is unknown.',
    criteria: [
      'The cuts work against the user\'s body type and height, such as hiding the waist of an hourglass figure or cutting the legs of a short user',
      'One piece works against the user\'s body type or height while the rest are neutral',
      'The cuts neither help nor hurt the user\'s body type and height, or the body is unknown',
      'The cuts favor the user\'s body type and height, such as defining the waist or lengthening the legs where that helps',
    ],
  },
  weather_fit: {
    type: 'score',
    instructions:
      'How well does the outfit suit today\'s weather in `context.weather`? When `context.weather` is null the weather is unknown: answer with the middle level, the one that says the weather is unknown.',
    criteria: [
      'The outfit is dangerous for the weather, such as sandals and shorts in snow or a heavy coat in a heat wave',
      'The outfit is uncomfortable for the weather: clearly too warm, too cold, or without protection on a rainy day',
      'The weather is unknown, or the outfit suits it only in part',
      'The outfit suits the weather, with a small mismatch such as a layer that is slightly too light',
      'The outfit is exactly right for the temperature and the rain or sun, with suitable shoes and layers',
    ],
  },
  occasion_fit: {
    type: 'score',
    instructions:
      'How well does the outfit suit the occasion in `context.occasion`? When it is null, judge it for an ordinary day out.',
    criteria: [
      'The outfit is wrong for the occasion, such as gym wear at the office or an evening gown at home',
      'The outfit is out of step with the occasion, too formal or too casual in a way other people would notice',
      'The outfit is acceptable for the occasion, though one piece is a little off',
      'The outfit is exactly what the occasion calls for',
    ],
  },
  style_match: {
    type: 'score',
    instructions: 'How well does the outfit express the styles the user likes, listed in `user.styles`?',
    criteria: [
      'The outfit contradicts every style the user likes, such as a tracksuit for someone who only likes elegant looks',
      'The outfit has little to do with the styles the user likes',
      'The outfit partly reflects one of the user\'s styles, or the user listed no styles',
      'The outfit clearly expresses one or more of the styles the user likes',
    ],
  },
};

/** Level counts per dimension (the `nᵢ` of the composite score); pass this to the parsers. */
export const RATING_LEVELS = Object.fromEntries(
  Object.entries(SCORE_QUESTIONS).map(([dimension, question]) => [dimension, question.criteria.length]),
) as Record<RatingDimension, number>;

export const NOUL_QUESTIONS: Record<
  HardFailure,
  { type: 'noul'; instructions: string; criteria: { true: string; false: string } }
> = {
  inappropriate_for_occasion: {
    type: 'noul',
    instructions:
      'Would wearing this outfit to the occasion in `context.occasion` be inappropriate or embarrassing? When the occasion is null, answer no unless the outfit could not be worn in public.',
    criteria: {
      true: 'The outfit breaks what the occasion expects badly enough to embarrass the wearer, such as beachwear at the office or a tracksuit at a formal event',
      false: 'The outfit is acceptable for the occasion, even if it is not ideal',
    },
  },
  unsafe_for_weather: {
    type: 'noul',
    instructions:
      'Is this outfit unsafe or seriously uncomfortable for the weather in `context.weather`? When the weather is null, answer no.',
    criteria: {
      true: 'The outfit leaves the wearer exposed to cold, heat or rain in a way that could harm them or ruin their day, such as open shoes and no coat in freezing weather',
      false: 'The outfit is safe for the weather, even if it is not ideal',
    },
  },
};

export const WEAKEST_PIECE_INSTRUCTIONS =
  'Which single piece of `outfit`, named by its slot, weakens the outfit the most? Choose none when every piece works.';

/** What each Choice option means; a slot's option is the piece in `outfit` with that `slot`. */
export const WEAKEST_PIECE_OPTIONS: Record<Slot | typeof NO_WEAK_PIECE, string> = {
  top: 'The piece with slot "top": the shirt, sweater or other upper-body garment',
  bottom: 'The piece with slot "bottom": the pants, jeans, skirt or shorts',
  one_piece: 'The piece with slot "one_piece": the dress or jumpsuit',
  outerwear: 'The piece with slot "outerwear": the jacket, coat, blazer or vest',
  shoes: 'The piece with slot "shoes"',
  bag: 'The piece with slot "bag"',
  headwear: 'The piece with slot "headwear": the hat',
  accessory: 'A piece with slot "accessory": the belt, scarf, tie, jewelry, sunglasses or watch',
  none: 'No single piece weakens the outfit; changing any one of them would not improve it',
};

/** The outfit's distinct slots plus `none`, in outfit order (callers shuffle). */
export function weakestPieceOptions(outfit: readonly RatingPiece[]): (Slot | typeof NO_WEAK_PIECE)[] {
  return [...new Set(outfit.map((piece) => piece.slot)), NO_WEAK_PIECE];
}

/** The weakest-piece options are shuffled with `rand` every request (a Choice has a position bias; key order is option order). */
export function buildJevRequest(
  state: RatingState,
  rand: () => number,
): { model: typeof JEV_MODEL; state: RatingState; questions: Record<string, unknown> } {
  const offered = new Set<string>(weakestPieceOptions(state.outfit));
  const options = seededShuffle(
    Object.entries(WEAKEST_PIECE_OPTIONS).filter(([option]) => offered.has(option)),
    rand,
  );
  return {
    model: JEV_MODEL,
    state,
    questions: {
      ...SCORE_QUESTIONS,
      ...NOUL_QUESTIONS,
      [WEAKEST_PIECE]: {
        type: 'choice',
        instructions: WEAKEST_PIECE_INSTRUCTIONS,
        criteria: Object.fromEntries(options),
      },
    },
  };
}

// Jev's probability-weighted values can land a rounding error outside their range (1.0000000002).
const RANGE_TOLERANCE = 1e-9;

/** `value` clamped to [min, max] when it is a finite number within the tolerance of that range; otherwise null. */
export function inRange(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < min - RANGE_TOLERANCE || value > max + RANGE_TOLERANCE) return null;
  return Math.min(max, Math.max(min, value));
}

/** `none` → null; a slot → that slot; anything else → undefined (malformed). */
export function slotFromAnswer(value: unknown): Slot | null | undefined {
  if (value === NO_WEAK_PIECE) return null;
  return SLOTS.find((slot) => slot === value);
}

/**
 * Normalized dimension scores (0..1), hard-failure flags and the weakest slot. Never throws; null
 * when any answer is missing, mistyped or out of range beyond the rounding tolerance (else clamped).
 */
export function parseJevAnswers(body: unknown, levels: Record<RatingDimension, number>): RatingAnswers | null {
  if (!isRecord(body) || !isRecord(body.answers)) return null;
  const answers = new Map(Object.entries(body.answers));
  const levelCounts = new Map<string, number>(Object.entries(levels));

  const dims: [RatingDimension, { normalized: number; confidence: number }][] = [];
  for (const dimension of RATING_DIMENSIONS) {
    const answer = answers.get(dimension);
    const top = (levelCounts.get(dimension) ?? 0) - 1;
    if (!isRecord(answer) || answer.type !== 'score' || top < 1) return null;
    const score = inRange(answer.score, 0, top);
    const confidence = inRange(answer.confidence, 0, 1);
    if (score === null || confidence === null) return null;
    dims.push([dimension, { normalized: score / top, confidence }]);
  }

  const failures: [HardFailure, boolean][] = [];
  for (const failure of HARD_FAILURES) {
    const answer = answers.get(failure);
    const noul = isRecord(answer) && answer.type === 'noul' ? inRange(answer.noul, 0, 1) : null;
    if (noul === null) return null;
    failures.push([failure, noul > RATING_CONFIG.hardFailureThreshold]);
  }

  const choice = answers.get(WEAKEST_PIECE);
  if (!isRecord(choice) || choice.type !== 'choice') return null;
  const weakestSlot = slotFromAnswer(choice.choice);
  if (weakestSlot === undefined) return null;

  return withHardFailures(Object.fromEntries(dims) as DimensionScores, failures, weakestSlot);
}

/** `hardFailure` is the OR of the per-Noul flags. */
export function withHardFailures(
  dims: DimensionScores,
  failures: readonly (readonly [HardFailure, boolean])[],
  weakestSlot: Slot | null,
): RatingAnswers {
  const hardFailures = Object.fromEntries(failures) as Record<HardFailure, boolean>;
  return { dims, hardFailure: failures.some(([, failed]) => failed), hardFailures, weakestSlot };
}

const NEUTRAL_WEATHER_FIT = 0.5;

/** With no weather, neutral on weather (docs/ai.md#unknown-weather); known weather passes through. Never mutates. */
export function neutralizeUnknownWeather(answers: RatingAnswers, weather: WeatherSummary | null): RatingAnswers {
  if (weather !== null) return answers;
  const dims: DimensionScores = {
    ...answers.dims,
    weather_fit: { normalized: NEUTRAL_WEATHER_FIT, confidence: answers.dims.weather_fit.confidence },
  };
  return withHardFailures(
    dims,
    [
      ['inappropriate_for_occasion', answers.hardFailures.inappropriate_for_occasion],
      ['unsafe_for_weather', false],
    ],
    answers.weakestSlot,
  );
}

export function labelOf(score: number, bands: RatingBands = RATING_CONFIG.bands): RatingLabel {
  if (score >= bands.great) return 'great';
  if (score >= bands.good) return 'good';
  if (score >= bands.fair) return 'fair';
  return 'poor';
}

/**
 * `score = round(100 · Σ wᵢ · normalizedᵢ)`, capped on a hard failure; confidence per
 * `confidenceAggregate`, 0..100. The calibration script passes candidate weights and bands.
 */
export function composeRating(
  dims: DimensionScores,
  hardFailure: boolean,
  config: RatingConfig = RATING_CONFIG,
): { score: number; confidence: number; label: RatingLabel } {
  const weights = new Map<string, number>(Object.entries(config.weights));
  let weightedScore = 0;
  let weightedConfidence = 0;
  let minConfidence = 1;
  for (const [dimension, { normalized, confidence }] of Object.entries(dims)) {
    const weight = weights.get(dimension) ?? 0;
    weightedScore += weight * normalized;
    weightedConfidence += weight * confidence;
    minConfidence = Math.min(minConfidence, confidence);
  }
  const raw = Math.round(100 * weightedScore);
  const score = hardFailure ? Math.min(raw, config.hardFailureCap) : raw;
  const confidence = config.confidenceAggregate === 'min' ? minConfidence : weightedConfidence;
  return { score, confidence: Math.round(100 * confidence), label: labelOf(score, config.bands) };
}

const GOOD_AT_LEAST = 0.6;
const WARN_BELOW = 0.5;
const MAX_GOOD_REASONS = 2;
const MIN_REASONS = 2;
const MAX_REASONS = 3;
const MAX_REASON_COLORS = 3;

/** The 2–3 template reasons; the picking order: docs/ai.md#reasons. */
export function pickReasons(dims: DimensionScores, outfitColors: readonly GarmentColor[]): RatingReason[] {
  const order = (dimension: RatingDimension): number => RATING_DIMENSIONS.indexOf(dimension);
  const scored = (Object.entries(dims) as [RatingDimension, { normalized: number }][]).map(
    ([dimension, { normalized }]) => [dimension, Math.round(normalized * 1000) / 1000] as const,
  );
  const byStrength = [...scored].sort(([a, x], [b, y]) => y - x || order(a) - order(b));
  const byWeakness = [...scored].sort(([a, x], [b, y]) => x - y || order(a) - order(b));

  const goods = byStrength
    .filter(([, score]) => score >= GOOD_AT_LEAST)
    .slice(0, MAX_GOOD_REASONS)
    .map(([dimension]) => dimension);
  const warns: RatingDimension[] = [];
  const weakest = byWeakness[0];
  if (weakest !== undefined && weakest[1] < WARN_BELOW) warns.push(weakest[0]);

  const used = new Set<RatingDimension>([...goods, ...warns]);
  const count = (): number => goods.length + warns.length;
  if (count() < MIN_REASONS && warns.length === 0 && weakest !== undefined && weakest[1] < GOOD_AT_LEAST && !used.has(weakest[0])) {
    warns.push(weakest[0]);
    used.add(weakest[0]);
  }
  for (const [dimension, score] of byStrength) {
    if (count() >= MIN_REASONS) break;
    if (!used.has(dimension) && score >= WARN_BELOW) {
      goods.push(dimension);
      used.add(dimension);
    }
  }
  for (const [dimension] of byWeakness) {
    if (count() >= MIN_REASONS) break;
    if (!used.has(dimension)) {
      warns.push(dimension);
      used.add(dimension);
    }
  }

  const reasons: RatingReason[] = goods.map((dimension) => {
    const reason: RatingReason = { key: `rating.reason.${dimension}.good`, tone: 'good' };
    if (dimension === 'color_harmony') {
      reason.params = { colors: [...new Set(outfitColors)].slice(0, MAX_REASON_COLORS).join(',') };
    }
    return reason;
  });
  for (const dimension of warns) reasons.push({ key: `rating.reason.${dimension}.warn`, tone: 'warn' });
  return reasons.slice(0, MAX_REASONS);
}

// --- Composing a rating -----------------------------------------------------------------------

/**
 * The `RatingState`, picking each field explicitly so extra profile or garment columns never reach
 * a model. Pieces without a category are skipped; callers reject such outfits first.
 */
export function ratingState(
  profile: ProfileRow | null,
  context: { occasion: Occasion | null; weather: WeatherSummary | null; season: Season | null },
  outfit: readonly RuleGarment[],
): RatingState {
  const clothingType = profile?.clothing_type ?? null;
  return {
    user: {
      clothing_type: clothingType,
      body_type: profile?.body_type ?? null,
      height_bucket: heightBucket(profile?.height_cm ?? null, clothingType),
      age_group: profile?.age_group ?? null,
      styles: [...(profile?.styles ?? [])],
    },
    context: { occasion: context.occasion, weather: context.weather, season: context.season },
    outfit: outfit.flatMap((garment) =>
      garment.category === null
        ? []
        : [
            {
              slot: slotOf(garment.category),
              category: garment.category,
              colors: [...garment.colors],
              pattern: garment.pattern,
              formality: garment.formality,
              fit: garment.fit,
            },
          ],
    ),
  };
}

export type ComposedRating = { answers: RatingAnswers; score: number; confidence: number; label: RatingLabel };

/** Parsed answers made neutral on unknown weather, then composed into the score. */
export function composeAnswers(parsed: RatingAnswers, weather: WeatherSummary | null): ComposedRating {
  const answers = neutralizeUnknownWeather(parsed, weather);
  return { answers, ...composeRating(answers.dims, answers.hardFailure) };
}

/** One Jev rating of `state`, or null when Jev fails, times out or answers something unparseable. */
export async function jevRating(
  env: JevEnv,
  fetchFn: FetchFn,
  state: RatingState,
  rand: () => number,
): Promise<ComposedRating | null> {
  const parsed = parseJevAnswers(await runJev(env, fetchFn, buildJevRequest(state, rand)), RATING_LEVELS);
  return parsed === null ? null : composeAnswers(parsed, state.context.weather);
}
