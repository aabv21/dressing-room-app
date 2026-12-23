// The color palette's five questions and the fixed rules from answers to one of 12 seasons
// (docs/app.md#the-color-palette-srcpalette). The answers are never stored, only the season.
import type { ColorSeason } from './seasons';

/** Each question and its answers, in the order the screen asks them. */
export const QUESTIONS = [
  { id: 'veins', options: ['green', 'blue', 'unsure'] },
  { id: 'jewelry', options: ['gold', 'silver', 'both'] },
  { id: 'hair', options: ['platinum_ash', 'golden_blond', 'red', 'brown', 'dark_brown', 'black', 'none'] },
  { id: 'eyes', options: ['blue_gray', 'green', 'hazel', 'light_brown', 'dark_brown'] },
  { id: 'contrast', options: ['low', 'medium', 'high'] },
] as const;

type Question = (typeof QUESTIONS)[number];
export type QuestionId = Question['id'];

/** One answer per question. */
export type QuizAnswers = { [Q in Question as Q['id']]: Q['options'][number] };

/** The quiz on screen: an unanswered question is null. */
export type Draft = { [K in QuestionId]: QuizAnswers[K] | null };

export const EMPTY_DRAFT: Draft = { veins: null, jewelry: null, hair: null, eyes: null, contrast: null };

export function isComplete(draft: Draft): draft is QuizAnswers {
  return Object.values(draft).every((answer) => answer !== null);
}

/** A selfie's suggestions in the questions still open; an answer the person already picked stays. */
export function fillUnanswered(draft: Draft, suggestion: Partial<QuizAnswers>): { draft: Draft; filled: QuestionId[] } {
  const open = new Set(Object.entries(draft).flatMap(([id, answer]) => (answer === null ? [id] : [])));
  const kept = Object.entries(suggestion).filter(([id]) => open.has(id));
  return { draft: { ...draft, ...Object.fromEntries(kept) }, filled: kept.map(([id]) => id as QuestionId) };
}

// Warm +1, cool -1 (hue); deep +1, light -1 (depth). Anything not listed leans neither way.
const HAIR_HUE: Partial<Record<QuizAnswers['hair'], number>> = { platinum_ash: -1, golden_blond: 1, red: 1 };
const HAIR_DEPTH: Partial<Record<QuizAnswers['hair'], number>> = { platinum_ash: -1, golden_blond: -1, dark_brown: 1, black: 1 };
const EYE_HUE: Partial<Record<QuizAnswers['eyes'], number>> = { blue_gray: -1, green: 1, hazel: 1 };
const EYE_DEPTH: Partial<Record<QuizAnswers['eyes'], number>> = { blue_gray: -1, dark_brown: 1 };
const LEAN = { green: 1, blue: -1, gold: 1, silver: -1, low: -1, high: 1 } as const;

const lean = (answer: string, table: Partial<Record<string, number>>): number =>
  Object.entries(table).find(([key]) => key === answer)?.[1] ?? 0;

type Family = 'spring' | 'summer' | 'autumn' | 'winter';

/**
 * The family, the usual way: contrast first (cool and high is winter, cool and low summer, warm and high
 * spring, warm and low autumn), depth at medium contrast. A neutral undertone takes its quadrant from both.
 */
function familyOf(hue: number, depth: number, contrast: number): Family {
  if (hue > 0) return contrast > 0 || (contrast === 0 && depth < 0) ? 'spring' : 'autumn';
  if (hue < 0) return contrast > 0 || (contrast === 0 && depth > 0) ? 'winter' : 'summer';
  if (contrast > 0) return depth < 0 ? 'spring' : 'winter';
  if (contrast < 0) return depth > 0 ? 'autumn' : 'summer';
  if (depth > 0) return 'winter';
  return depth < 0 ? 'spring' : 'summer';
}

type Trait = 'bright' | 'soft' | 'light' | 'deep' | 'true';

// Each family's three seasons by the trait that makes them, in tie order.
const FAMILY_SEASONS = new Map<Family, readonly (readonly [Trait, ColorSeason])[]>([
  ['spring', [['bright', 'bright_spring'], ['light', 'light_spring'], ['true', 'warm_spring']]],
  ['summer', [['soft', 'soft_summer'], ['light', 'light_summer'], ['true', 'cool_summer']]],
  ['autumn', [['soft', 'soft_autumn'], ['deep', 'deep_autumn'], ['true', 'warm_autumn']]],
  ['winter', [['bright', 'bright_winter'], ['deep', 'deep_winter'], ['true', 'cool_winter']]],
]);

// One scale for the three traits, weighted so each season keeps a fair share of the answer sets.
function strengthOf(trait: Trait, hue: number, depth: number, contrast: number): number {
  switch (trait) {
    case 'light':
      return -4 * depth;
    case 'deep':
      return 4 * depth;
    case 'bright':
      return 6 * contrast;
    case 'soft':
      return -6 * contrast;
    case 'true':
      return 3 * Math.abs(hue);
  }
}

/**
 * The season for a full set of answers (docs/app.md#the-color-palette-srcpalette): `familyOf`, then the
 * family's season whose trait is strongest (ties: bright or soft, then light or deep, then true). A neutral
 * undertone is never a true warm or cool season.
 */
export function seasonFor(answers: QuizAnswers): ColorSeason {
  const hue = 2 * lean(answers.veins, LEAN) + 2 * lean(answers.jewelry, LEAN) + lean(answers.hair, HAIR_HUE) + lean(answers.eyes, EYE_HUE);
  const depth = 2 * lean(answers.hair, HAIR_DEPTH) + lean(answers.eyes, EYE_DEPTH);
  const contrast = lean(answers.contrast, LEAN);
  let best: { season: ColorSeason; strength: number } | null = null;
  for (const [trait, season] of FAMILY_SEASONS.get(familyOf(hue, depth, contrast)) ?? []) {
    if (trait === 'true' && hue === 0) continue;
    const strength = strengthOf(trait, hue, depth, contrast);
    if (best === null || strength > best.strength) best = { season, strength };
  }
  return best?.season ?? 'soft_summer';
}
