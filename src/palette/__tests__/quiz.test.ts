import { EMPTY_DRAFT, isComplete, QUESTIONS, type QuizAnswers, seasonFor } from '../quiz';
import { COLOR_SEASONS } from '../seasons';

const answers = (
  hair: QuizAnswers['hair'],
  eyes: QuizAnswers['eyes'],
  veins: QuizAnswers['veins'],
  jewelry: QuizAnswers['jewelry'],
  contrast: QuizAnswers['contrast'],
): QuizAnswers => ({ veins, jewelry, hair, eyes, contrast });

test('the five questions, in order, with their answers', () => {
  expect(QUESTIONS.map((question) => [question.id, question.options])).toEqual([
    ['veins', ['green', 'blue', 'unsure']],
    ['jewelry', ['gold', 'silver', 'both']],
    ['hair', ['platinum_ash', 'golden_blond', 'red', 'brown', 'dark_brown', 'black', 'none']],
    ['eyes', ['blue_gray', 'green', 'hazel', 'light_brown', 'dark_brown']],
    ['contrast', ['low', 'medium', 'high']],
  ]);
});

test.each([
  [answers('dark_brown', 'dark_brown', 'green', 'gold', 'medium'), 'deep_autumn'],
  [answers('black', 'dark_brown', 'blue', 'silver', 'high'), 'deep_winter'],
  [answers('golden_blond', 'blue_gray', 'green', 'gold', 'low'), 'light_spring'],
  [answers('platinum_ash', 'blue_gray', 'unsure', 'both', 'medium'), 'light_summer'],
  [answers('red', 'green', 'green', 'gold', 'medium'), 'warm_autumn'],
  [answers('golden_blond', 'green', 'green', 'gold', 'high'), 'warm_spring'],
  [answers('brown', 'hazel', 'unsure', 'gold', 'high'), 'bright_spring'],
  [answers('dark_brown', 'blue_gray', 'blue', 'silver', 'high'), 'bright_winter'],
  [answers('black', 'blue_gray', 'blue', 'silver', 'medium'), 'cool_winter'],
  [answers('platinum_ash', 'blue_gray', 'blue', 'silver', 'low'), 'cool_summer'],
  [answers('brown', 'hazel', 'unsure', 'both', 'low'), 'soft_autumn'],
  [answers('brown', 'blue_gray', 'blue', 'silver', 'low'), 'soft_summer'],
] as const)('%o is %s', (given, season) => {
  expect(seasonFor(given)).toBe(season);
});

test('all neutral answers (nothing leans any way) are soft autumn', () => {
  expect(seasonFor(answers('brown', 'light_brown', 'unsure', 'both', 'medium'))).toBe('soft_autumn');
  expect(seasonFor(answers('none', 'light_brown', 'unsure', 'both', 'medium'))).toBe('soft_autumn');
});

test('every combination of answers gives one of the 12 seasons, and each season is reachable', () => {
  const seen = new Set<string>();
  const [veins, jewelry, hair, eyes, contrast] = QUESTIONS.map((question) => question.options);
  let combinations = 0;
  for (const v of veins ?? [])
    for (const j of jewelry ?? [])
      for (const h of hair ?? [])
        for (const e of eyes ?? [])
          for (const c of contrast ?? []) {
            const season = seasonFor({ veins: v, jewelry: j, hair: h, eyes: e, contrast: c } as QuizAnswers);
            expect(COLOR_SEASONS).toContain(season);
            seen.add(season);
            combinations += 1;
          }
  expect(combinations).toBe(3 * 3 * 7 * 5 * 3);
  expect([...seen].sort()).toEqual([...COLOR_SEASONS].sort());
});

test('a draft is complete only once every question has an answer', () => {
  expect(isComplete(EMPTY_DRAFT)).toBe(false);
  const full = answers('brown', 'hazel', 'unsure', 'both', 'low');
  expect(isComplete(full)).toBe(true);
  expect(isComplete({ ...full, contrast: null })).toBe(false);
  expect(isComplete({ ...full, hair: null })).toBe(false);
});
