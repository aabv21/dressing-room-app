import type { ColorAverage, GarmentCutoutNative, NativeCropRect } from '../../../modules/garment-cutout';

// The module resolves the native side once, at import (see colorFix.test.ts): each test sets what the
// lookup returns, then re-imports the sampling with a fresh registry.
const mockRequireOptionalNativeModule = jest.fn<GarmentCutoutNative | null, [string]>();
jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => mockRequireOptionalNativeModule(name),
}));

const averageColors = jest.fn<Promise<ColorAverage[]>, [string, NativeCropRect[]]>();
const withAverage: GarmentCutoutNative = { isAvailable: () => true, cutOut: () => Promise.resolve(null), averageColors };
// What APK 1.3.0's module looks like: no `averageColors`.
const beforeAverage: GarmentCutoutNative = { isAvailable: () => true, cutOut: () => Promise.resolve(null) };

async function load(native: GarmentCutoutNative | null): Promise<typeof import('../colorSampling')> {
  mockRequireOptionalNativeModule.mockReturnValue(native);
  jest.resetModules();
  return import('../colorSampling');
}

beforeEach(() => {
  averageColors.mockReset();
});

test('an old build without averageColors offers no sampling and fails clearly if called', async () => {
  const { canSampleColors, sampleColors } = await load(beforeAverage);
  const { NativeUnavailableError } = await import('../../../modules/garment-cutout');

  expect(canSampleColors()).toBe(false);
  const call = sampleColors('file:///cache/Camera/selfie.jpg', [{ x: 0, y: 0, width: 1, height: 1 }]);
  await expect(call).rejects.toBeInstanceOf(NativeUnavailableError);
  await expect(call).rejects.toThrow(/APK 1\.4\.0/);
});

test('a build without the module at all has no sampling either', async () => {
  const { canSampleColors, sampleColors } = await load(null);

  expect(canSampleColors()).toBe(false);
  await expect(sampleColors('file:///selfie.jpg', [])).rejects.toThrow(/averageColors/);
});

test('each rect is kept inside the photo before it reaches the native side', async () => {
  const { canSampleColors, sampleColors } = await load(withAverage);
  averageColors.mockResolvedValue([{ red: 1, green: 2, blue: 3, pixels: 4 }]);

  expect(canSampleColors()).toBe(true);
  await sampleColors('file:///selfie.jpg', [{ x: -0.1, y: 0.2, width: 1.3, height: 0.1 }]);

  expect(averageColors).toHaveBeenCalledWith('file:///selfie.jpg', [
    { x: 0, y: 0.2, width: 1, height: expect.closeTo(0.1, 9) as number },
  ]);
});

test('a region with no usable pixel, or a channel that is not a number, is null; the others are colors', async () => {
  const { sampleColors } = await load(withAverage);
  averageColors.mockResolvedValue([
    { red: 200.5, green: 100, blue: 50, pixels: 12 },
    { red: 0, green: 0, blue: 0, pixels: 0 },
    { red: Number.NaN, green: 10, blue: 10, pixels: 3 },
  ]);
  const rect = { x: 0.1, y: 0.1, width: 0.2, height: 0.2 };

  await expect(sampleColors('file:///selfie.jpg', [rect, rect, rect])).resolves.toEqual([
    { red: 200.5, green: 100, blue: 50 },
    null,
    null,
  ]);
});

test('an answer with fewer entries than rects leaves the missing ones null', async () => {
  const { sampleColors } = await load(withAverage);
  averageColors.mockResolvedValue([{ red: 9, green: 9, blue: 9, pixels: 1 }]);
  const rect = { x: 0, y: 0, width: 1, height: 1 };

  await expect(sampleColors('file:///selfie.jpg', [rect, rect])).resolves.toEqual([{ red: 9, green: 9, blue: 9 }, null]);
});
