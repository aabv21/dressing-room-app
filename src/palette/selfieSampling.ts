// The selfie from shutter to suggested answers: take it, sample it on the phone, delete it whatever happens
// (docs/app.md#the-color-palette-srcpalette). The photo never leaves the phone.
import { deletePhoto } from '../closet/upload/preparePhoto';
import { type Rgb, sampleColors } from './colorSampling';
import type { QuizAnswers } from './quiz';
import { sampleRects, type Size } from './selfieFrame';
import { type SelfieSamples, suggestAnswers } from './selfieRules';

/** What the camera hands back: a file and its upright size. */
export type Picture = { uri: string; width: number; height: number };

function mean(colors: readonly (Rgb | null | undefined)[]): Rgb | null {
  const usable = colors.filter((color): color is Rgb => color !== null && color !== undefined);
  if (usable.length === 0) return null;
  const sum = (pick: (color: Rgb) => number): number => usable.reduce((total, color) => total + pick(color), 0) / usable.length;
  return { red: sum((c) => c.red), green: sum((c) => c.green), blue: sum((c) => c.blue) };
}

/** `sampleRects`' five colors as one sample each: the hair, the eyes' mean and the cheeks' mean. */
export function combineSamples(colors: readonly (Rgb | null)[]): SelfieSamples {
  const [hair, leftEye, rightEye, leftCheek, rightCheek] = colors;
  return { hair: hair ?? null, eyes: mean([leftEye, rightEye]), skin: mean([leftCheek, rightCheek]) };
}

/**
 * Takes the selfie, samples the oval's regions and returns the answers they suggest. The photo is deleted
 * as soon as it's sampled, or failed to be; a capture that failed wrote nothing to delete.
 */
export async function captureSuggestions(take: () => Promise<Picture>, viewfinder: Size): Promise<Partial<QuizAnswers>> {
  const picture = await take();
  try {
    return suggestAnswers(combineSamples(await sampleColors(picture.uri, sampleRects(viewfinder, picture))));
  } finally {
    deletePhoto(picture.uri);
  }
}
