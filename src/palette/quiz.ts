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

// Warm +1, cool -1 (hue); deep +1, light -1 (depth). Anything not listed leans neither way.
const HAIR_HUE: Partial<Record<QuizAnswers['hair'], number>> = { platinum_ash: -1, golden_blond: 1, red: 1 };
const HAIR_DEPTH: Partial<Record<QuizAnswers['hair'], number>> = { platinum_ash: -1, golden_blond: -1, dark_brown: 1, black: 1 };
const EYE_HUE: Partial<Record<QuizAnswers['eyes'], number>> = { blue_gray: -1, green: 1, hazel: 1 };
const EYE_DEPTH: Partial<Record<QuizAnswers['eyes'], number>> = { blue_gray: -1, dark_brown: 1 };
const LEAN = { green: 1, blue: -1, gold: 1, silver: -1, low: -1, high: 1 } as const;

const lean = (answer: string, table: Partial<Record<string, number>>): number =>
  Object.entries(table).find(([key]) => key === answer)?.[1] ?? 0;

/**
 * The season for a full set of answers. Hue, depth and clarity are scored on one integer scale (each
 * -6…6); the strongest picks the season's family (ties: hue, then depth, then clarity) and the other two
 * pick between its two seasons. All three at 0 is soft autumn.
 */
export function seasonFor(answers: QuizAnswers): ColorSeason {
  const hue = 2 * lean(answers.veins, LEAN) + 2 * lean(answers.jewelry, LEAN) + lean(answers.hair, HAIR_HUE) + lean(answers.eyes, EYE_HUE);
  const depth = 2 * (2 * lean(answers.hair, HAIR_DEPTH) + lean(answers.eyes, EYE_DEPTH));
  const clarity = 6 * lean(answers.contrast, LEAN);
  const strongest = Math.max(Math.abs(hue), Math.abs(depth), Math.abs(clarity));

  if (strongest === 0) return 'soft_autumn';
  if (Math.abs(hue) === strongest) {
    if (hue > 0) return clarity - depth > 0 ? 'warm_spring' : 'warm_autumn';
    return clarity + depth > 0 ? 'cool_winter' : 'cool_summer';
  }
  if (Math.abs(depth) === strongest) {
    if (depth > 0) return 2 * hue - clarity >= 0 ? 'deep_autumn' : 'deep_winter';
    return 2 * hue + clarity > 0 ? 'light_spring' : 'light_summer';
  }
  if (clarity > 0) return hue - depth > 0 ? 'bright_spring' : 'bright_winter';
  return 2 * hue + depth >= 0 ? 'soft_autumn' : 'soft_summer';
}
