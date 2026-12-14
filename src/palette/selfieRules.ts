// Fixed Lab rules from a selfie's samples to suggested quiz answers (docs/app.md#the-color-palette-srcpalette).
// Light skews every sample, so they only prefill: the person's own answers decide.
import type { Rgb } from './colorSampling';
import type { QuizAnswers } from './quiz';

/** CIE 1976 L*a*b* (D65): lightness 0–100, then green–red and blue–yellow. */
export type Lab = { L: number; a: number; b: number };

/** The selfie's mean colors: both cheeks, both eyes, the hair; null where no pixel was usable. */
export type SelfieSamples = { skin: Rgb | null; hair: Rgb | null; eyes: Rgb | null };

const toLinear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const EPSILON = (6 / 29) ** 3;
const labF = (t: number): number => (t > EPSILON ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);

/** An encoded sRGB color (0–255) in Lab, through linear light and XYZ under D65. */
export function srgbToLab({ red, green, blue }: Rgb): Lab {
  const r = toLinear(red);
  const g = toLinear(green);
  const b = toLinear(blue);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  return { L: 116 * labF(y) - 16, a: 500 * (labF(x) - labF(y)), b: 200 * (labF(y) - labF(z)) };
}

const chroma = ({ a, b }: Lab): number => Math.hypot(a, b);
const hueAngle = ({ a, b }: Lab): number => (Math.atan2(b, a) * 180) / Math.PI;

function undertone(skin: Lab): Pick<QuizAnswers, 'veins' | 'jewelry'> {
  // A nearly gray sample says nothing about the hue.
  if (chroma(skin) >= 6) {
    const hue = hueAngle(skin);
    if (hue >= 60) return { veins: 'green', jewelry: 'gold' };
    if (hue <= 45) return { veins: 'blue', jewelry: 'silver' };
  }
  return { veins: 'unsure', jewelry: 'both' };
}

function hairOf(hair: Lab): QuizAnswers['hair'] {
  if (hair.L < 14) return 'black';
  if (hair.L < 30) return 'dark_brown';
  if (chroma(hair) >= 25 && hueAngle(hair) <= 60 && hair.L < 65) return 'red';
  if (hair.L < 52) return 'brown';
  return hair.b >= 18 ? 'golden_blond' : 'platinum_ash';
}

// The region holds the iris with the white of the eye, lashes and skin, so only two cases read clearly.
function eyesOf(eyes: Lab, skin: Lab | null): QuizAnswers['eyes'] | undefined {
  if (eyes.b <= 4 && eyes.L >= 30) return 'blue_gray';
  if (skin !== null && eyes.L <= skin.L - 35) return 'dark_brown';
  return undefined;
}

function contrastOf(hair: Lab, skin: Lab): QuizAnswers['contrast'] {
  const apart = Math.abs(hair.L - skin.L);
  if (apart >= 45) return 'high';
  if (apart <= 20) return 'low';
  return 'medium';
}

/** The answers the samples suggest; an answer whose sample is missing or unclear is left out. */
export function suggestFromLab(samples: { skin: Lab | null; hair: Lab | null; eyes: Lab | null }): Partial<QuizAnswers> {
  const { skin, hair, eyes } = samples;
  const eyeColor = eyes === null ? undefined : eyesOf(eyes, skin);
  return {
    ...(skin === null ? {} : undertone(skin)),
    ...(hair === null ? {} : { hair: hairOf(hair) }),
    ...(eyeColor === undefined ? {} : { eyes: eyeColor }),
    ...(hair === null || skin === null ? {} : { contrast: contrastOf(hair, skin) }),
  };
}

export function suggestAnswers({ skin, hair, eyes }: SelfieSamples): Partial<QuizAnswers> {
  const lab = (color: Rgb | null): Lab | null => (color === null ? null : srgbToLab(color));
  return suggestFromLab({ skin: lab(skin), hair: lab(hair), eyes: lab(eyes) });
}
