import { type Lab, srgbToLab, suggestFromLab, suggestAnswers } from '../selfieRules';

/** A Lab color from its lightness, chroma and hue angle in degrees. */
function lch(L: number, chroma: number, hue: number): Lab {
  const radians = (hue * Math.PI) / 180;
  return { L, a: chroma * Math.cos(radians), b: chroma * Math.sin(radians) };
}

const rgb = (red: number, green: number, blue: number) => ({ red, green, blue });

describe('srgbToLab', () => {
  test.each([
    [rgb(255, 255, 255), { L: 100, a: 0, b: 0 }],
    [rgb(0, 0, 0), { L: 0, a: 0, b: 0 }],
    [rgb(255, 0, 0), { L: 53.24, a: 80.09, b: 67.2 }],
    [rgb(233, 190, 160), { L: 80.01, a: 11.17, b: 20.96 }],
  ])('%o is %o (D65, CIE 1976)', (color, expected) => {
    const lab = srgbToLab(color);
    expect(lab.L).toBeCloseTo(expected.L, 1);
    expect(lab.a).toBeCloseTo(expected.a, 1);
    expect(lab.b).toBeCloseTo(expected.b, 1);
  });
});

describe('the undertone, from the cheeks', () => {
  const undertone = (skin: Lab) => {
    const { veins, jewelry } = suggestFromLab({ skin, hair: null, eyes: null });
    return [veins, jewelry];
  };

  test('a hue angle of 60° or more is warm', () => {
    expect(undertone(lch(70, 20, 60.01))).toEqual(['green', 'gold']);
    expect(undertone(lch(70, 20, 75))).toEqual(['green', 'gold']);
  });

  test('45° or less is cool', () => {
    expect(undertone(lch(70, 20, 44.99))).toEqual(['blue', 'silver']);
    expect(undertone(lch(70, 20, 20))).toEqual(['blue', 'silver']);
  });

  test('between them is neutral', () => {
    expect(undertone(lch(70, 20, 59.9))).toEqual(['unsure', 'both']);
    expect(undertone(lch(70, 20, 45.1))).toEqual(['unsure', 'both']);
  });

  test('a cheek sample that is not skin-like (chroma 6 or more outside 0°–100°) suggests no undertone, contrast or dark eyes', () => {
    for (const skin of [lch(70, 20, -0.1), lch(70, 20, -45), lch(70, 20, 100.1), lch(60, 40, 180)]) {
      expect(suggestFromLab({ skin, hair: { L: 10, a: 0, b: 0 }, eyes: { L: 20, a: 5, b: 10 } })).toEqual({ hair: 'black' });
    }
    expect(undertone(lch(70, 20, 0))).toEqual(['blue', 'silver']);
    expect(undertone(lch(70, 20, 100))).toEqual(['green', 'gold']);
  });

  test('a nearly gray sample (chroma under 6) says nothing about the hue: neutral', () => {
    expect(undertone(lch(70, 5.9, 75))).toEqual(['unsure', 'both']);
    expect(undertone(lch(70, 6, 75))).toEqual(['green', 'gold']);
  });
});

describe('the hair', () => {
  const hair = (sample: Lab) => suggestFromLab({ skin: null, hair: sample, eyes: null }).hair;

  test('by lightness: black under 14, dark brown under 30', () => {
    expect(hair(lch(13.9, 5, 50))).toBe('black');
    expect(hair(lch(14, 5, 50))).toBe('dark_brown');
    expect(hair(lch(29.9, 30, 50))).toBe('dark_brown');
  });

  test('red: chroma 25 or more, hue 60° or less, lightness under 65', () => {
    expect(hair(lch(30, 25, 60))).toBe('red');
    expect(hair(lch(30, 24.9, 50))).toBe('brown');
    expect(hair(lch(40, 30, 60.1))).toBe('brown');
    expect(hair(lch(64.9, 30, 50))).toBe('red');
    expect(hair(lch(65, 30, 50))).toBe('golden_blond');
  });

  test('red only between 10° and 60°: a saturated sample at a negative hue is never red', () => {
    expect(hair(lch(30, 25, 10.01))).toBe('red');
    expect(hair(lch(40, 30, 9.9))).toBeUndefined();
    expect(hair(lch(40, 30, -10))).toBeUndefined();
    expect(hair(lch(40, 45, -60))).toBeUndefined();
  });

  test('a saturated sample outside hair hues (10°–100°) suggests no hair at all, light or dark', () => {
    expect(hair(lch(20, 25, -80))).toBeUndefined();
    expect(hair(lch(70, 30, 100.1))).toBeUndefined();
    expect(hair(lch(70, 30, 160))).toBeUndefined();
    expect(hair(lch(70, 30, 100))).toBe('golden_blond');
  });

  test('a nearly gray sample keeps its lightness reading whatever its hue', () => {
    expect(hair(lch(10, 5, -120))).toBe('black');
    expect(hair(lch(60, 19.9, -90))).toBe('platinum_ash');
  });

  test('a blue, purple or teal wall or cap at the top of the oval suggests neither hair nor contrast', () => {
    for (const color of [rgb(60, 90, 200), rgb(110, 50, 130), rgb(40, 130, 140), rgb(20, 30, 70)]) {
      const suggested = suggestAnswers({ skin: rgb(233, 190, 160), hair: color, eyes: null });
      expect(suggested.hair).toBeUndefined();
      expect(suggested.contrast).toBeUndefined();
      expect(suggested.veins).toBe('green');
    }
  });

  test('brown under 52; above, golden blond with b 18 or more, else platinum or ash', () => {
    expect(hair(lch(51.9, 10, 80))).toBe('brown');
    expect(hair({ L: 52, a: 2, b: 18 })).toBe('golden_blond');
    expect(hair({ L: 52, a: 2, b: 17.9 })).toBe('platinum_ash');
  });
});

describe('the eyes, only when the sample is clear', () => {
  const eyes = (sample: Lab, skin: Lab | null = { L: 80, a: 11, b: 21 }) => suggestFromLab({ skin, hair: null, eyes: sample }).eyes;

  test('a region with no yellow (b 4 or less) and lightness 30 or more reads blue or gray', () => {
    expect(eyes({ L: 46, a: 0, b: -18 })).toBe('blue_gray');
    expect(eyes({ L: 30, a: 0, b: 4 })).toBe('blue_gray');
    expect(eyes({ L: 29.9, a: 0, b: 4 }, null)).toBeUndefined();
  });

  test('a region 35 or more darker than the cheeks reads dark brown', () => {
    expect(eyes({ L: 45, a: 7, b: 10 })).toBe('dark_brown');
    expect(eyes({ L: 45.1, a: 7, b: 10 })).toBeUndefined();
    expect(eyes({ L: 20, a: 7, b: 10 }, null)).toBeUndefined();
  });

  test('anything else suggests nothing', () => {
    expect(eyes({ L: 60, a: 5, b: 4.1 })).toBeUndefined();
  });
});

describe('the contrast, between hair and cheeks', () => {
  const contrast = (hair: number, skin: number) =>
    suggestFromLab({ skin: { L: skin, a: 10, b: 20 }, hair: { L: hair, a: 5, b: 10 }, eyes: null }).contrast;

  test('45 or more apart is high, 20 or less is low, between is medium', () => {
    expect(contrast(20, 65)).toBe('high');
    expect(contrast(20, 64.9)).toBe('medium');
    expect(contrast(50, 70)).toBe('low');
    expect(contrast(70, 50)).toBe('low');
    expect(contrast(50, 70.1)).toBe('medium');
  });

  test('needs both samples', () => {
    expect(suggestFromLab({ skin: { L: 80, a: 10, b: 20 }, hair: null, eyes: null }).contrast).toBeUndefined();
    expect(suggestFromLab({ skin: null, hair: { L: 10, a: 0, b: 0 }, eyes: null }).contrast).toBeUndefined();
  });
});

test('no sample suggests nothing', () => {
  expect(suggestAnswers({ skin: null, hair: null, eyes: null })).toEqual({});
});

test('a whole selfie: warm light skin, black hair, dark eyes', () => {
  expect(suggestAnswers({ skin: rgb(233, 190, 160), hair: rgb(25, 25, 25), eyes: rgb(70, 50, 40) })).toEqual({
    veins: 'green',
    jewelry: 'gold',
    hair: 'black',
    eyes: 'dark_brown',
    contrast: 'high',
  });
});

test('a whole selfie: cool skin, ash blond hair, blue eyes', () => {
  expect(suggestAnswers({ skin: rgb(230, 180, 170), hair: rgb(180, 170, 150), eyes: rgb(90, 110, 140) })).toEqual({
    veins: 'blue',
    jewelry: 'silver',
    hair: 'platinum_ash',
    eyes: 'blue_gray',
    contrast: 'low',
  });
});
