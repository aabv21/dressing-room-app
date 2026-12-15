jest.mock('expo-file-system', () =>
  jest.requireActual<typeof import('../../test/memoryFileSystem')>('../../test/memoryFileSystem').memoryFileSystem(),
);
jest.mock('expo-widgets', () => ({ widgetsDirectory: 'file:///files/ExpoWidgets' }));
const mockUpdateSnapshot = jest.fn<undefined, [OutfitWidgetProps]>();
jest.mock('../OutfitWidget.android', () => ({
  outfitWidget: {
    updateSnapshot: (props: OutfitWidgetProps) => {
      mockUpdateSnapshot(props);
    },
  },
}));
let mockLocale: 'en' | 'es' = 'en';
jest.mock('../../i18n', () => ({ ...jest.requireActual<typeof import('../../i18n')>('../../i18n'), appLocale: () => mockLocale }));

import { mockFs, resetMemoryFs } from '../../test/memoryFileSystem';
import { clearOutfitWidget, publishOutfitWidget, type PublishPiece } from '../outfitWidgetStore.android';
import type { OutfitWidgetProps } from '../widgetProps';

const FOLDER = 'file:///files/ExpoWidgets/outfit';

const piece = (id: string, category: PublishPiece['category'], thumbUrl: string | undefined, photoVersion = 1): PublishPiece => ({
  id,
  category,
  colors: ['white'],
  photoVersion,
  thumbUrl,
});

const blouse = piece('blouse-id', 'blouse', 'https://signed/blouse');
const jeans = piece('jeans-id', 'jeans', 'https://signed/jeans');
const sneakers = piece('sneakers-id', 'sneakers', 'https://signed/sneakers');

const input = (pieces: readonly PublishPiece[]) => ({ day: '2026-12-14', locale: 'en' as const, pieces, weather: null, worn: false });

function lastProps(): OutfitWidgetProps {
  const call = mockUpdateSnapshot.mock.lastCall;
  if (call === undefined) throw new Error('no snapshot written');
  return call[0];
}
const folderFiles = (): string[] => [...mockFs.files.keys()].filter((uri) => uri.startsWith(`${FOLDER}/`)).sort();

beforeEach(() => {
  resetMemoryFs();
  mockFs.dirs.add('file:///files/ExpoWidgets');
  for (const name of ['blouse', 'jeans', 'sneakers']) mockFs.remote.set(`https://signed/${name}`, new Uint8Array([1, 2, 3]));
  mockUpdateSnapshot.mockClear();
  mockLocale = 'en';
});

test("a publish copies each piece's thumbnail for the widget and shows the copies", async () => {
  await publishOutfitWidget(input([blouse, jeans, sneakers]));

  expect(folderFiles()).toEqual([`${FOLDER}/blouse-id-1.webp`, `${FOLDER}/jeans-id-1.webp`, `${FOLDER}/sneakers-id-1.webp`]);
  expect(lastProps()).toMatchObject({ kind: 'outfit', day: '2026-12-14' });
  expect(lastProps().photos.map((photo) => photo.uri)).toEqual([
    `${FOLDER}/blouse-id-1.webp`,
    `${FOLDER}/jeans-id-1.webp`,
    `${FOLDER}/sneakers-id-1.webp`,
  ]);
});

test('a copy already there is reused without downloading, and a replaced photo gets a new copy', async () => {
  await publishOutfitWidget(input([blouse, jeans]));
  mockFs.remote.clear();
  mockFs.remote.set('https://signed/jeans-v2', new Uint8Array([9]));

  await publishOutfitWidget(input([blouse, piece('jeans-id', 'jeans', 'https://signed/jeans-v2', 2)]));

  expect(lastProps().photos.map((photo) => photo.uri)).toEqual([`${FOLDER}/blouse-id-1.webp`, `${FOLDER}/jeans-id-2.webp`]);
  expect(folderFiles()).toEqual([`${FOLDER}/blouse-id-1.webp`, `${FOLDER}/jeans-id-2.webp`]);
});

test('a piece without a photo gets an empty tile: no signed URL, or a download that fails', async () => {
  mockFs.remote.set('https://signed/jeans', new Error('offline'));

  await publishOutfitWidget(input([blouse, jeans, piece('shoe-id', 'sneakers', undefined)]));

  expect(lastProps().photos.map((photo) => photo.uri)).toEqual([`${FOLDER}/blouse-id-1.webp`, null, null]);
  expect(folderFiles()).toEqual([`${FOLDER}/blouse-id-1.webp`]);
});

test("a cut-off download never becomes a copy: it lands under another name first", async () => {
  mockFs.dirs.add(FOLDER);
  mockFs.files.set(`${FOLDER}/blouse-id-1.webp.part`, new Uint8Array([1]));

  await publishOutfitWidget(input([blouse]));

  expect(folderFiles()).toEqual([`${FOLDER}/blouse-id-1.webp`]);
  expect(mockFs.files.get(`${FOLDER}/blouse-id-1.webp`)).toEqual(new Uint8Array([1, 2, 3]));
});

test('the next outfit drops the copies the widget no longer shows', async () => {
  await publishOutfitWidget(input([blouse, jeans]));
  await publishOutfitWidget(input([sneakers]));

  expect(folderFiles()).toEqual([`${FOLDER}/sneakers-id-1.webp`]);
});

test("a clear shows the empty state in the app's language and deletes every copy", async () => {
  await publishOutfitWidget(input([blouse]));
  mockLocale = 'es';

  await clearOutfitWidget();

  expect(lastProps()).toMatchObject({ kind: 'empty', day: null, message: 'Abrir Dressing Room', photos: [] });
  expect(folderFiles()).toEqual([]);
  expect(mockFs.dirs.has(FOLDER)).toBe(false);
});

test('a clear during a publish wins: the publish shows nothing and leaves no copy behind', async () => {
  const publishing = publishOutfitWidget(input([blouse, jeans]));
  const clearing = clearOutfitWidget();
  await Promise.all([publishing, clearing]);

  expect(mockUpdateSnapshot).toHaveBeenCalledTimes(1);
  expect(lastProps().kind).toBe('empty');
  expect(folderFiles()).toEqual([]);
});

test('neither call throws when the widget or the files fail', async () => {
  mockUpdateSnapshot.mockImplementation(() => {
    throw new Error('no widget module');
  });

  await expect(publishOutfitWidget(input([blouse]))).resolves.toBeUndefined();
  await expect(clearOutfitWidget()).resolves.toBeUndefined();
  expect(folderFiles()).toEqual([]);
  mockUpdateSnapshot.mockReset();
});
