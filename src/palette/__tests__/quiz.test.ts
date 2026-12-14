import { EMPTY_DRAFT, fillUnanswered, isComplete, QUESTIONS, type QuizAnswers, seasonFor } from '../quiz';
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
  [answers('golden_blond', 'blue_gray', 'green', 'gold', 'medium'), 'light_spring'],
  [answers('golden_blond', 'green', 'green', 'gold', 'high'), 'warm_spring'],
  [answers('brown', 'light_brown', 'green', 'both', 'high'), 'bright_spring'],
  [answers('platinum_ash', 'blue_gray', 'unsure', 'both', 'medium'), 'light_summer'],
  [answers('platinum_ash', 'blue_gray', 'blue', 'silver', 'low'), 'cool_summer'],
  [answers('brown', 'light_brown', 'unsure', 'both', 'medium'), 'soft_summer'],
  [answers('brown', 'hazel', 'unsure', 'both', 'low'), 'soft_autumn'],
  [answers('red', 'green', 'green', 'gold', 'medium'), 'warm_autumn'],
  [answers('dark_brown', 'dark_brown', 'green', 'gold', 'medium'), 'deep_autumn'],
  [answers('black', 'dark_brown', 'blue', 'silver', 'high'), 'deep_winter'],
  [answers('platinum_ash', 'blue_gray', 'blue', 'silver', 'high'), 'cool_winter'],
  [answers('brown', 'light_brown', 'blue', 'both', 'high'), 'bright_winter'],
] as const)('%o is %s', (given, season) => {
  expect(seasonFor(given)).toBe(season);
});

/** Every answer set, once each. */
function everyAnswerSet(): QuizAnswers[] {
  const [veins, jewelry, hair, eyes, contrast] = QUESTIONS.map((question) => question.options);
  const sets: QuizAnswers[] = [];
  for (const v of veins ?? [])
    for (const j of jewelry ?? [])
      for (const h of hair ?? [])
        for (const e of eyes ?? [])
          for (const c of contrast ?? []) sets.push({ veins: v, jewelry: j, hair: h, eyes: e, contrast: c } as QuizAnswers);
  return sets;
}

test('contrast picks the family the usual way: cool and high is winter, cool and low summer, warm and high spring, warm and low autumn', () => {
  for (const set of everyAnswerSet()) {
    const season = seasonFor(set);
    const cool = set.veins === 'blue' && set.jewelry === 'silver';
    const warm = set.veins === 'green' && set.jewelry === 'gold';
    if (cool && set.contrast === 'high') expect(season).toMatch(/_winter$/);
    if (cool && set.contrast === 'low') expect(season).toMatch(/_summer$/);
    if (warm && set.contrast === 'high') expect(season).toMatch(/_spring$/);
    if (warm && set.contrast === 'low') expect(season).toMatch(/_autumn$/);
  }
});

test('cool coloring with high contrast is a winter even when everything else is light', () => {
  expect(seasonFor(answers('platinum_ash', 'blue_gray', 'blue', 'silver', 'high'))).toMatch(/^(cool|bright)_winter$/);
  expect(seasonFor(answers('platinum_ash', 'blue_gray', 'blue', 'silver', 'low'))).not.toMatch(/_winter$/);
});

test('a neutral undertone never gives a true (warm or cool) season: all neutral answers are soft summer', () => {
  for (const set of everyAnswerSet()) {
    if (set.veins !== 'unsure' || set.jewelry !== 'both') continue;
    const neutralHair = set.hair === 'brown' || set.hair === 'dark_brown' || set.hair === 'black' || set.hair === 'none';
    if (neutralHair && (set.eyes === 'light_brown' || set.eyes === 'dark_brown')) {
      expect(['warm_spring', 'cool_summer', 'warm_autumn', 'cool_winter']).not.toContain(seasonFor(set));
    }
  }
  expect(seasonFor(answers('brown', 'light_brown', 'unsure', 'both', 'medium'))).toBe('soft_summer');
  expect(seasonFor(answers('none', 'light_brown', 'unsure', 'both', 'medium'))).toBe('soft_summer');
});

test('every answer set gives one of the 12 seasons, and each season gets between 5 % and 15 % of them', () => {
  const sets = everyAnswerSet();
  expect(sets).toHaveLength(3 * 3 * 7 * 5 * 3);
  const counts = new Map<string, number>(COLOR_SEASONS.map((season) => [season, 0]));
  for (const set of sets) {
    const season = seasonFor(set);
    expect(COLOR_SEASONS).toContain(season);
    counts.set(season, (counts.get(season) ?? 0) + 1);
  }
  for (const [season, count] of counts) {
    expect([season, count >= sets.length * 0.05]).toEqual([season, true]);
    expect([season, count <= sets.length * 0.15]).toEqual([season, true]);
  }
});

test('a draft is complete only once every question has an answer', () => {
  expect(isComplete(EMPTY_DRAFT)).toBe(false);
  const full = answers('brown', 'hazel', 'unsure', 'both', 'low');
  expect(isComplete(full)).toBe(true);
  expect(isComplete({ ...full, contrast: null })).toBe(false);
  expect(isComplete({ ...full, hair: null })).toBe(false);
});

test('suggestions fill only the questions still open, and say which they filled', () => {
  const draft = { ...EMPTY_DRAFT, veins: 'blue' as const };
  expect(fillUnanswered(draft, { veins: 'green', jewelry: 'gold', hair: 'black' })).toEqual({
    draft: { ...draft, jewelry: 'gold', hair: 'black' },
    filled: ['jewelry', 'hair'],
  });
  expect(fillUnanswered(draft, { veins: 'green' })).toEqual({ draft, filled: [] });
  expect(fillUnanswered(EMPTY_DRAFT, {})).toEqual({ draft: EMPTY_DRAFT, filled: [] });
});
