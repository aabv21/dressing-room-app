// The photo copies the app leaves in its cache: which URIs are its own copies, the launch sweep and the
// account-deletion removal.
jest.mock('expo-file-system', () =>
  jest.requireActual<typeof import('../../test/memoryFileSystem')>('../../test/memoryFileSystem').memoryFileSystem(),
);

import { mockFs, resetMemoryFs } from '../../test/memoryFileSystem';
import { isCacheCopy, removePhotoCaches, SWEEP_AFTER_MS, sweepPhotoCaches } from '../photoCache';

const NOW = 1_800_000_000_000;

function file(uri: string, ageMs: number | null): void {
  mockFs.files.set(uri, new Uint8Array([1]));
  if (ageMs !== null) mockFs.modified.set(uri, NOW - ageMs);
}

beforeEach(() => {
  resetMemoryFs();
  for (const dir of ['file:///cache', 'file:///cache/ImagePicker', 'file:///cache/garment-cutout', 'file:///cache/Camera']) mockFs.dirs.add(dir);
});

test('a copy in the app cache is its own; a gallery original, the documents folder or a content URI never is', () => {
  expect(isCacheCopy('file:///cache/ImagePicker/1.jpg')).toBe(true);
  expect(isCacheCopy('file:///cache/garment-cutout/2.png')).toBe(true);
  expect(isCacheCopy('file:///storage/emulated/0/DCIM/IMG_1.jpg')).toBe(false);
  expect(isCacheCopy('file:///document/uploads/a-source.jpg')).toBe(false);
  expect(isCacheCopy('content://media/external/images/1')).toBe(false);
  expect(isCacheCopy('file:///cachedir/ImagePicker/1.jpg')).toBe(false);
});

test('the launch sweep deletes the picker copies, camera shots and cut-out outputs older than 10 minutes, and nothing else', () => {
  expect(SWEEP_AFTER_MS).toBe(10 * 60_000);
  file('file:///cache/ImagePicker/old.jpg', SWEEP_AFTER_MS + 1);
  file('file:///cache/ImagePicker/fresh.jpg', 60_000);
  file('file:///cache/garment-cutout/old.png', 3 * 60 * 60_000);
  file('file:///cache/garment-cutout/working.jpg', 5_000);
  file('file:///cache/garment-cutout/unknown-age.jpg', null);
  // expo-camera's shots, the color palette's selfie among them, when a killed app left one.
  file('file:///cache/Camera/old-selfie.jpg', 3 * 60 * 60_000);
  file('file:///cache/Camera/fresh-shot.jpg', 30_000);
  file('file:///cache/other.webp', 3 * 60 * 60_000);

  sweepPhotoCaches(NOW);

  expect([...mockFs.files.keys()].sort()).toEqual([
    'file:///cache/Camera/fresh-shot.jpg',
    'file:///cache/ImagePicker/fresh.jpg',
    'file:///cache/garment-cutout/unknown-age.jpg',
    'file:///cache/garment-cutout/working.jpg',
    'file:///cache/other.webp',
  ]);
});

test('a missing folder is skipped, and the other one is still swept', () => {
  mockFs.dirs.delete('file:///cache/ImagePicker');
  file('file:///cache/garment-cutout/old.png', SWEEP_AFTER_MS + 1);

  expect(() => {
    sweepPhotoCaches(NOW);
  }).not.toThrow();
  expect(mockFs.files.has('file:///cache/garment-cutout/old.png')).toBe(false);
});

test('account deletion removes the three folders whole, whatever their age', () => {
  file('file:///cache/ImagePicker/fresh.jpg', 1_000);
  file('file:///cache/garment-cutout/working.jpg', 1_000);
  file('file:///cache/Camera/shot.jpg', 1_000);
  file('file:///cache/other.webp', 1_000);

  removePhotoCaches();

  expect([...mockFs.files.keys()]).toEqual(['file:///cache/other.webp']);
  expect(mockFs.dirs.has('file:///cache/ImagePicker')).toBe(false);
  expect(mockFs.dirs.has('file:///cache/garment-cutout')).toBe(false);
  expect(mockFs.dirs.has('file:///cache/Camera')).toBe(false);
});
