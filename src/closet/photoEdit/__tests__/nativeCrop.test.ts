import type { GarmentCutoutNative, NativeCropRect } from '../../../../modules/garment-cutout';

// The module resolves the native side once, at import (see cutout.test.ts): each test sets what the
// lookup returns, then re-imports the crop with a fresh registry.
const mockRequireOptionalNativeModule = jest.fn<GarmentCutoutNative | null, [string]>();
jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => mockRequireOptionalNativeModule(name),
}));

const crop = jest.fn<Promise<{ uri: string; width: number; height: number }>, [string, NativeCropRect, number]>();
const withCrop: GarmentCutoutNative = { isAvailable: () => true, cutOut: () => Promise.resolve(null), crop };
// An older dev build: the module has `adjust` (APK 1.4.0's first cut) but no `crop`.
const beforeCrop: GarmentCutoutNative = { isAvailable: () => true, cutOut: () => Promise.resolve(null) };

async function load(native: GarmentCutoutNative | null): Promise<typeof import('../nativeCrop')> {
  mockRequireOptionalNativeModule.mockReturnValue(native);
  jest.resetModules();
  return import('../nativeCrop');
}

beforeEach(() => {
  crop.mockReset().mockResolvedValue({ uri: 'file:///cache/garment-cutout/cut.jpg', width: 1536, height: 2048 });
});

test('a build without the native crop falls back, and a direct call fails clearly', async () => {
  const { canCropNatively, cropNatively } = await load(beforeCrop);
  const { NativeUnavailableError } = await import('../../../../modules/garment-cutout');

  expect(canCropNatively()).toBe(false);
  const call = cropNatively('file:///photo.jpg', { x: 0, y: 0, width: 1, height: 1 }, 2048);
  await expect(call).rejects.toBeInstanceOf(NativeUnavailableError);
  await expect(call).rejects.toThrow(/crop/);
});

test('no module at all: no native crop either', async () => {
  const { canCropNatively } = await load(null);

  expect(canCropNatively()).toBe(false);
});

test('the native crop gets the rect inside the photo and the longest side, and answers the file and its size', async () => {
  const { canCropNatively, cropNatively } = await load(withCrop);

  expect(canCropNatively()).toBe(true);
  await expect(cropNatively('file:///photo.jpg', { x: -0.1, y: 0.2, width: 1.3, height: 0.5 }, 2048)).resolves.toEqual({
    uri: 'file:///cache/garment-cutout/cut.jpg',
    width: 1536,
    height: 2048,
  });
  expect(crop).toHaveBeenCalledWith(
    'file:///photo.jpg',
    { x: 0, y: 0.2, width: 1, height: expect.closeTo(0.5, 9) as number },
    2048,
  );
});
