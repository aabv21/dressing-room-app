import type { AdjustOptions, GarmentCutoutNative } from '../../../../modules/garment-cutout';

// The module resolves the native side once, at import (see cutout.test.ts): each test sets what the
// lookup returns, then re-imports the color fix with a fresh registry.
const mockRequireOptionalNativeModule = jest.fn<GarmentCutoutNative | null, [string]>();
jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => mockRequireOptionalNativeModule(name),
}));

const adjust = jest.fn<Promise<string>, [string, AdjustOptions]>();
const withAdjust: GarmentCutoutNative = { isAvailable: () => true, cutOut: () => Promise.resolve(null), adjust };
// What APK 1.3.0's module looks like: no `adjust`.
const beforeAdjust: GarmentCutoutNative = { isAvailable: () => true, cutOut: () => Promise.resolve(null) };

async function load(native: GarmentCutoutNative | null): Promise<typeof import('../colorFix')> {
  mockRequireOptionalNativeModule.mockReturnValue(native);
  jest.resetModules();
  return import('../colorFix');
}

beforeEach(() => {
  adjust.mockReset().mockResolvedValue('file:///cache/garment-cutout/fixed.jpg');
});

test('an old build without adjust hides the color fix and fails clearly if called', async () => {
  const { canFixColor, adjustPhoto } = await load(beforeAdjust);
  const { NativeUnavailableError } = await import('../../../../modules/garment-cutout');

  expect(canFixColor()).toBe(false);
  const call = adjustPhoto('file:///photo.jpg', { warmth: 0.2, tint: 0, exposure: 0, auto: false });
  await expect(call).rejects.toBeInstanceOf(NativeUnavailableError);
  await expect(call).rejects.toThrow(/APK 1\.4\.0/);
});

test('a build without the module at all has no color fix either', async () => {
  const { canFixColor, adjustPhoto } = await load(null);

  expect(canFixColor()).toBe(false);
  await expect(adjustPhoto('file:///photo.jpg', { warmth: 0, tint: 0, exposure: 0.5, auto: false })).rejects.toThrow(/APK 1\.4\.0/);
});

test('adjustPhoto hands the native side settings within -1…1', async () => {
  const { canFixColor, adjustPhoto } = await load(withAdjust);

  expect(canFixColor()).toBe(true);
  await expect(adjustPhoto('file:///photo.jpg', { warmth: 2, tint: -3, exposure: 0.25, auto: true })).resolves.toBe(
    'file:///cache/garment-cutout/fixed.jpg',
  );
  expect(adjust).toHaveBeenCalledWith('file:///photo.jpg', { warmth: 1, tint: -1, exposure: 0.25, auto: true });
});

test('neutral settings are recognized, and any slider or Auto is a change', async () => {
  const { isNeutral, NEUTRAL_COLOR } = await load(withAdjust);

  expect(isNeutral(NEUTRAL_COLOR)).toBe(true);
  expect(isNeutral({ ...NEUTRAL_COLOR, auto: true })).toBe(false);
  expect(isNeutral({ ...NEUTRAL_COLOR, tint: 0.01 })).toBe(false);
});

test('slider positions map to settings and back', async () => {
  const { fromSlider, sliderValue } = await load(withAdjust);

  expect(sliderValue(-1)).toBe(-100);
  expect(sliderValue(0.37)).toBe(37);
  expect(fromSlider(sliderValue(0.37))).toBeCloseTo(0.37, 6);
  expect(fromSlider(150)).toBe(1);
});
