// A poll option's image: the card captured as PNG (react-native-view-shot writes no WebP on iOS), then at most
// 600 px a side as WebP through expo-image-manipulator, read back as bytes, every temporary file let go.
import { File } from 'expo-file-system';
import { captureRef, releaseCapture } from 'react-native-view-shot';

import { capturePollImage, POLL_IMAGE_MAX } from '../pollImage';

type Size = { width: number; height: number };
const mockResizes: { width?: number; height?: number }[] = [];
const mockSaves: { format?: string; compress?: number }[] = [];
const mockReleased: string[] = [];
let mockStart: Size = { width: 780, height: 1170 };

const mockFail = { manipulate: false };
jest.mock('expo-image-manipulator', () => ({
  ImageManipulator: {
    manipulate: () => {
      if (mockFail.manipulate) throw new Error('cannot decode');
      let size = mockStart;
      const context = {
        resize: (target: { width?: number; height?: number }) => {
          mockResizes.push(target);
          const scale = target.width !== undefined ? target.width / size.width : (target.height ?? size.height) / size.height;
          size = { width: Math.round(size.width * scale), height: Math.round(size.height * scale) };
          return context;
        },
        renderAsync: () =>
          Promise.resolve({
            ...size,
            release: () => mockReleased.push(`image ${String(size.width)}`),
            saveAsync: (options: { format?: string; compress?: number }) => {
              mockSaves.push(options);
              return Promise.resolve({ uri: 'file:///cache/option.webp', ...size });
            },
          }),
        release: () => mockReleased.push('context'),
      };
      return context;
    },
  },
  SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' },
}));

const mockDeleted: string[] = [];
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    exists: true,
    bytes: () => Promise.resolve(new Uint8Array([82, 73, 70, 70])),
    delete: () => mockDeleted.push(uri),
  })),
}));

beforeEach(() => {
  mockResizes.length = 0;
  mockSaves.length = 0;
  mockReleased.length = 0;
  mockDeleted.length = 0;
  jest.mocked(releaseCapture).mockClear();
});

test('captures PNG, scales the long side to 600 px, saves WebP and answers its bytes', async () => {
  const target = { current: null };
  expect(await capturePollImage(target)).toEqual(new Uint8Array([82, 73, 70, 70]));
  expect(captureRef).toHaveBeenCalledWith(target, { format: 'png', quality: 1, result: 'tmpfile' });
  expect(POLL_IMAGE_MAX).toBe(600);
  expect(mockResizes).toEqual([{ height: 600 }]);
  expect(mockSaves).toEqual([{ format: 'webp', compress: 0.8 }]);
  expect(File).toHaveBeenCalledWith('file:///cache/option.webp');
  expect(releaseCapture).toHaveBeenCalledWith('file:///cache/outfit.png');
  expect(mockDeleted).toEqual(['file:///cache/option.webp']);
  expect(mockReleased).toContain('context');
});

test('a card already within 600 px keeps its size', async () => {
  mockStart = { width: 300, height: 450 };
  await capturePollImage({ current: null });
  expect(mockResizes).toEqual([]);
  mockStart = { width: 780, height: 1170 };
});

test('a capture the manipulator can’t open still lets the PNG go', async () => {
  mockFail.manipulate = true;
  try {
    await expect(capturePollImage({ current: null })).rejects.toThrow('cannot decode');
    expect(releaseCapture).toHaveBeenCalledWith('file:///cache/outfit.png');
  } finally {
    mockFail.manipulate = false;
  }
});
