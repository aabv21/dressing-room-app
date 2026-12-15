jest.mock('expo-file-system', () =>
  jest.requireActual<typeof import('../../test/memoryFileSystem')>('../../test/memoryFileSystem').memoryFileSystem(),
);

const mockClearMemory = jest.fn(() => Promise.resolve(true));
const mockClearDisk = jest.fn(() => Promise.resolve(true));
jest.mock('expo-image', () => ({ Image: { clearMemoryCache: () => mockClearMemory(), clearDiskCache: () => mockClearDisk() } }));

const mockClearOutfitWidget = jest.fn(() => Promise.resolve());
jest.mock('../../widget/outfitWidgetStore', () => ({ clearOutfitWidget: () => mockClearOutfitWidget() }));

import { mockFs, resetMemoryFs } from '../../test/memoryFileSystem';
import { forgetDeviceFiles, removeExports } from '../deviceFiles';

beforeEach(() => {
  resetMemoryFs();
  mockClearOutfitWidget.mockClear();
  mockFs.dirs.add('file:///cache');
  for (const name of ['dressing-room-export-2026-11-01.json', 'dressing-room-export-2026-12-01.zip', 'other.json', 'photo.webp']) {
    mockFs.files.set(`file:///cache/${name}`, new Uint8Array([1]));
  }
  mockFs.dirs.add('file:///cache/export-photos');
  mockFs.files.set('file:///cache/export-photos/0.webp', new Uint8Array([1]));
  mockFs.dirs.add('file:///cache/DocumentPicker');
  mockFs.files.set('file:///cache/DocumentPicker/abc.zip', new Uint8Array([1]));
});

test('removeExports deletes the JSON and ZIP exports and the photos an export left behind, and nothing else', () => {
  removeExports();

  expect([...mockFs.files.keys()].sort()).toEqual(['file:///cache/DocumentPicker/abc.zip', 'file:///cache/other.json', 'file:///cache/photo.webp']);
  expect(mockFs.dirs.has('file:///cache/export-photos')).toBe(false);
});

test('forgetDeviceFiles also deletes the picked copies of an imported file and clears the image caches', async () => {
  await forgetDeviceFiles();

  expect([...mockFs.files.keys()].sort()).toEqual(['file:///cache/other.json', 'file:///cache/photo.webp']);
  expect(mockFs.dirs.has('file:///cache/DocumentPicker')).toBe(false);
  expect(mockClearMemory).toHaveBeenCalled();
  expect(mockClearDisk).toHaveBeenCalled();
});

test('forgetDeviceFiles deletes the picker copies and the cut-out outputs too: a mirror photo may show the person', async () => {
  for (const dir of ['file:///cache/ImagePicker', 'file:///cache/garment-cutout']) mockFs.dirs.add(dir);
  mockFs.files.set('file:///cache/ImagePicker/selfie.jpg', new Uint8Array([1]));
  mockFs.files.set('file:///cache/garment-cutout/preview.jpg', new Uint8Array([1]));

  await forgetDeviceFiles();

  expect([...mockFs.files.keys()].sort()).toEqual(['file:///cache/other.json', 'file:///cache/photo.webp']);
  expect(mockFs.dirs.has('file:///cache/ImagePicker')).toBe(false);
  expect(mockFs.dirs.has('file:///cache/garment-cutout')).toBe(false);
});

test('forgetDeviceFiles still clears the image caches when a folder is already gone', async () => {
  mockFs.dirs.clear();
  mockFs.files.clear();

  await forgetDeviceFiles();

  expect(mockClearDisk).toHaveBeenCalled();
});

test("forgetDeviceFiles clears the home-screen widget and its photo copies, even when another step fails", async () => {
  mockClearDisk.mockRejectedValueOnce(new Error('disk'));

  await forgetDeviceFiles();

  expect(mockClearOutfitWidget).toHaveBeenCalledTimes(1);
});
