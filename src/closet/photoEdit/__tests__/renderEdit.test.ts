import { adjustPhoto } from '../colorFix';
import { FULL_RECT } from '../cropRect';
import { canCropNatively, cropNatively } from '../nativeCrop';
import { cropPreview, makePreview, renderEdit } from '../renderEdit';
import { deletePhoto } from '../../upload/preparePhoto';

type Size = { width: number; height: number };
type LoadOptions = { maxWidth?: number; maxHeight?: number };
type PixelRect = { originX: number; originY: number; width: number; height: number };
type FakeImage = Size & { release: jest.Mock; saveAsync: jest.Mock<Promise<Size & { uri: string }>, [{ format?: string; compress?: number }]> };
type FakeContext = {
  crop: jest.Mock<FakeContext, [PixelRect]>;
  resize: jest.Mock<FakeContext, [{ width?: number; height?: number }]>;
  renderAsync: jest.Mock<Promise<FakeImage>, []>;
  release: jest.Mock;
};

const mockManipulate = jest.fn<FakeContext, [string | FakeImage, LoadOptions | undefined]>();
jest.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: (source: string | FakeImage, options?: LoadOptions) => mockManipulate(source, options) },
  SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' },
}));
jest.mock('../colorFix', () => ({
  ...jest.requireActual<typeof import('../colorFix')>('../colorFix'),
  adjustPhoto: jest.fn(),
}));
jest.mock('../nativeCrop', () => ({ canCropNatively: jest.fn(), cropNatively: jest.fn() }));
jest.mock('../../upload/preparePhoto', () => ({
  ...jest.requireActual<typeof import('../../upload/preparePhoto')>('../../upload/preparePhoto'),
  deletePhoto: jest.fn(),
}));

const NEUTRAL = { warmth: 0, tint: 0, exposure: 0, auto: false };
const WARMER = { warmth: 0.3, tint: 0, exposure: 0, auto: false };
const saves: { size: Size; options: { format?: string; compress?: number } }[] = [];
const crops: PixelRect[] = [];
const images: FakeImage[] = [];
const contexts: FakeContext[] = [];
let failCrop = false;

function fakeContext(start: Size): FakeContext {
  let size = start;
  const context: FakeContext = {
    crop: jest.fn((rect: PixelRect) => {
      crops.push(rect);
      size = { width: rect.width, height: rect.height };
      return context;
    }),
    resize: jest.fn((target: { width?: number; height?: number }) => {
      const scale = target.width !== undefined ? target.width / size.width : (target.height ?? size.height) / size.height;
      size = { width: Math.round(size.width * scale), height: Math.round(size.height * scale) };
      return context;
    }),
    renderAsync: jest.fn(() => {
      if (failCrop && context.crop.mock.calls.length > 0) return Promise.reject(new Error('out of memory'));
      const rendered = size;
      const image: FakeImage = {
        ...rendered,
        release: jest.fn(),
        saveAsync: jest.fn((options: { format?: string; compress?: number }) => {
          saves.push({ size: rendered, options });
          return Promise.resolve({ uri: `file:///cache/ImageManipulator/${String(saves.length)}.${options.format ?? 'jpeg'}`, ...rendered });
        }),
      };
      images.push(image);
      return Promise.resolve(image);
    }),
    release: jest.fn(),
  };
  contexts.push(context);
  return context;
}

/** The file on disk has `size`; a decoder honors the load options unless told not to. */
function photoOfSize(size: Size, { ignoreLoadOptions = false } = {}): void {
  mockManipulate.mockImplementation((source, options) => {
    if (typeof source !== 'string') return fakeContext({ width: source.width, height: source.height });
    const scale = ignoreLoadOptions ? 1 : Math.min(1, (options?.maxWidth ?? Infinity) / size.width, (options?.maxHeight ?? Infinity) / size.height);
    return fakeContext({ width: Math.round(size.width * scale), height: Math.round(size.height * scale) });
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  saves.length = 0;
  crops.length = 0;
  images.length = 0;
  contexts.length = 0;
  failCrop = false;
  jest.mocked(adjustPhoto).mockResolvedValue('file:///cache/garment-cutout/fixed.jpg');
  // The tests below this block run the fallback: a dev build whose module has no native crop.
  jest.mocked(canCropNatively).mockReturnValue(false);
  jest.mocked(cropNatively).mockResolvedValue({ uri: 'file:///cache/garment-cutout/cut.jpg', width: 1536, height: 2048 });
});

describe('with the native crop', () => {
  beforeEach(() => {
    jest.mocked(canCropNatively).mockReturnValue(true);
  });

  test('the preview is the whole photo cut natively at 1024 px, nothing decoded in JS', async () => {
    jest.mocked(cropNatively).mockResolvedValue({ uri: 'file:///cache/garment-cutout/preview.jpg', width: 768, height: 1024 });

    await expect(makePreview({ uri: 'file:///photo.jpg', alpha: false })).resolves.toEqual({
      uri: 'file:///cache/garment-cutout/preview.jpg',
      width: 768,
      height: 1024,
    });
    expect(cropNatively).toHaveBeenCalledWith('file:///photo.jpg', FULL_RECT, 1024);
    expect(mockManipulate).not.toHaveBeenCalled();
  });

  test('the final crop is the region decoded natively at 2048 px, whatever the photo size', async () => {
    const crop = { x: 0.5, y: 0.5, width: 0.25, height: 0.25 };

    await expect(renderEdit(source(), { crop, color: NEUTRAL }, 4 / 3)).resolves.toBe('file:///cache/garment-cutout/cut.jpg');
    expect(cropNatively).toHaveBeenCalledWith('file:///photo.jpg', crop, 2048);
    expect(mockManipulate).not.toHaveBeenCalled();
  });

  test('a crop and a color fix adjust the native crop, then delete it', async () => {
    await renderEdit(source(), { crop: { x: 0, y: 0, width: 0.5, height: 1 }, color: WARMER }, 4 / 3);

    expect(adjustPhoto).toHaveBeenCalledWith('file:///cache/garment-cutout/cut.jpg', WARMER);
    expect(deletePhoto).toHaveBeenCalledWith('file:///cache/garment-cutout/cut.jpg');
  });
});

function source(): { uri: string; alpha: boolean } {
  return { uri: 'file:///photo.jpg', alpha: false };
}

describe('makePreview', () => {
  test('is one decode capped at 1024 px, saved as a JPEG', async () => {
    photoOfSize({ width: 8000, height: 6000 });

    await expect(makePreview({ uri: 'file:///photo.jpg', alpha: false })).resolves.toEqual({
      uri: 'file:///cache/ImageManipulator/1.jpeg',
      width: 1024,
      height: 768,
    });
    expect(mockManipulate).toHaveBeenCalledWith('file:///photo.jpg', { maxWidth: 1024, maxHeight: 1024 });
    expect(saves[0]?.options).toEqual({ format: 'jpeg', compress: 0.92 });
  });

  test('a decoder that ignores the bound is resized to it', async () => {
    photoOfSize({ width: 6000, height: 8000 }, { ignoreLoadOptions: true });

    await expect(makePreview({ uri: 'file:///photo.jpg', alpha: false })).resolves.toMatchObject({ width: 768, height: 1024 });
  });

  test('a photo that may be transparent is saved as a PNG', async () => {
    photoOfSize({ width: 784, height: 600 });

    await makePreview({ uri: 'file:///cache/garment.webp', alpha: true });
    expect(saves[0]?.options).toEqual({ format: 'png' });
  });

  test('every decoded image and context is released', async () => {
    photoOfSize({ width: 8000, height: 6000 }, { ignoreLoadOptions: true });

    await makePreview({ uri: 'file:///photo.jpg', alpha: false });
    for (const image of images) expect(image.release).toHaveBeenCalled();
    for (const context of contexts) expect(context.release).toHaveBeenCalled();
  });
});

describe('cropPreview', () => {
  const preview = { uri: 'file:///cache/preview.jpg', width: 1024, height: 768 };

  test('the whole photo is the preview itself', async () => {
    await expect(cropPreview(preview, FULL_RECT, false)).resolves.toBe('file:///cache/preview.jpg');
    expect(mockManipulate).not.toHaveBeenCalled();
  });

  test('a crop is cut from the preview', async () => {
    photoOfSize({ width: 1024, height: 768 });

    await expect(cropPreview(preview, { x: 0.25, y: 0.5, width: 0.5, height: 0.5 }, true)).resolves.toBe(
      'file:///cache/ImageManipulator/1.png',
    );
    expect(crops).toEqual([{ originX: 256, originY: 384, width: 512, height: 384 }]);
  });
});

describe('renderEdit', () => {
  const source = { uri: 'file:///photo.jpg', alpha: false };

  test('the whole photo with neutral colors changes nothing', async () => {
    await expect(renderEdit(source, { crop: FULL_RECT, color: NEUTRAL }, 4 / 3)).resolves.toBeNull();
    expect(mockManipulate).not.toHaveBeenCalled();
    expect(adjustPhoto).not.toHaveBeenCalled();
  });

  test('a small crop decodes larger, never past 4096 px, and crops in decoded pixels', async () => {
    photoOfSize({ width: 8000, height: 6000 });

    const uri = await renderEdit(source, { crop: { x: 0.5, y: 0.5, width: 0.25, height: 0.25 }, color: NEUTRAL }, 4 / 3);

    expect(mockManipulate).toHaveBeenCalledWith('file:///photo.jpg', { maxWidth: 4096, maxHeight: 4096 });
    expect(crops).toEqual([{ originX: 2048, originY: 1536, width: 1024, height: 768 }]);
    expect(uri).toBe('file:///cache/ImageManipulator/1.jpeg');
    expect(saves[0]?.options).toEqual({ format: 'jpeg', compress: 0.92 });
  });

  test('a decoder that ignores the bound still leaves at most 2048 px', async () => {
    photoOfSize({ width: 8000, height: 6000 }, { ignoreLoadOptions: true });

    await renderEdit(source, { crop: { x: 0, y: 0, width: 0.9, height: 0.9 }, color: NEUTRAL }, 4 / 3);

    expect(saves[0]?.size).toEqual({ width: 2048, height: 1536 });
  });

  test('a cut-out keeps its transparency: the crop is a PNG', async () => {
    photoOfSize({ width: 784, height: 784 });

    await renderEdit({ uri: 'file:///cache/garment.webp', alpha: true }, { crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }, color: NEUTRAL }, 1);

    expect(saves[0]?.options).toEqual({ format: 'png' });
  });

  test('color alone adjusts the source itself, without decoding it here', async () => {
    await expect(renderEdit(source, { crop: FULL_RECT, color: WARMER }, 4 / 3)).resolves.toBe('file:///cache/garment-cutout/fixed.jpg');
    expect(adjustPhoto).toHaveBeenCalledWith('file:///photo.jpg', WARMER);
    expect(mockManipulate).not.toHaveBeenCalled();
  });

  test('a crop and a color fix adjust the crop, then delete it', async () => {
    photoOfSize({ width: 4000, height: 3000 });

    await expect(renderEdit(source, { crop: { x: 0, y: 0, width: 0.5, height: 1 }, color: WARMER }, 4 / 3)).resolves.toBe(
      'file:///cache/garment-cutout/fixed.jpg',
    );
    expect(adjustPhoto).toHaveBeenCalledWith('file:///cache/ImageManipulator/1.jpeg', WARMER);
    expect(deletePhoto).toHaveBeenCalledWith('file:///cache/ImageManipulator/1.jpeg');
  });

  test('a failed color fix still deletes the crop, and says so', async () => {
    photoOfSize({ width: 4000, height: 3000 });
    jest.mocked(adjustPhoto).mockRejectedValue(new Error('decode failed'));

    await expect(renderEdit(source, { crop: { x: 0, y: 0, width: 0.5, height: 1 }, color: WARMER }, 4 / 3)).rejects.toThrow('decode failed');
    expect(deletePhoto).toHaveBeenCalledWith('file:///cache/ImageManipulator/1.jpeg');
  });

  test('a failed crop releases what it decoded and says so', async () => {
    photoOfSize({ width: 4000, height: 3000 });
    failCrop = true;

    await expect(renderEdit(source, { crop: { x: 0, y: 0, width: 0.5, height: 1 }, color: NEUTRAL }, 4 / 3)).rejects.toThrow('out of memory');
    expect(images).toHaveLength(1);
    expect(images[0]?.release).toHaveBeenCalled();
    for (const context of contexts) expect(context.release).toHaveBeenCalled();
  });
});
