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
import { armOutfitWidget, clearOutfitWidget, publishOutfitWidget, type PublishPiece } from '../outfitWidgetStore.android';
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

const input = (pieces: readonly PublishPiece[], userId = 'user-1') => ({ userId, day: '2026-12-14', locale: 'en' as const, pieces, weather: null, worn: false });

function lastProps(): OutfitWidgetProps {
  const call = mockUpdateSnapshot.mock.lastCall;
  if (call === undefined) throw new Error('no snapshot written');
  return call[0];
}
const folderFiles = (): string[] => [...mockFs.files.keys()].filter((uri) => uri.startsWith(`${FOLDER}/`)).sort();

/** Lets the store's queued steps (and the memory downloads) run to the end. */
async function settle(): Promise<void> {
  for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Waits until a download of `url` has begun (bounded, so a store that never starts it fails the test). */
async function started(url: string): Promise<void> {
  for (let round = 0; round < 20 && !mockFs.downloading.includes(url); round += 1) await settle();
  expect(mockFs.downloading).toContain(url);
}

function gate(url: string): () => void {
  let open: () => void = () => undefined;
  mockFs.gates.set(url, new Promise<void>((resolve) => (open = resolve)));
  return () => {
    open();
  };
}

beforeEach(() => {
  resetMemoryFs();
  mockFs.dirs.add('file:///files/ExpoWidgets');
  for (const name of ['blouse', 'jeans', 'sneakers']) mockFs.remote.set(`https://signed/${name}`, new Uint8Array([1, 2, 3]));
  mockUpdateSnapshot.mockReset();
  mockLocale = 'en';
  armOutfitWidget('user-1');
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
  await settle();

  expect(lastProps()).toMatchObject({ kind: 'empty', day: null, message: 'Abrir Dressing Room', photos: [] });
  expect(folderFiles()).toEqual([]);
  expect(mockFs.dirs.has(FOLDER)).toBe(false);
});

test('a clear during a publish wins: the publish shows nothing and leaves no copy behind', async () => {
  const publishing = publishOutfitWidget(input([blouse, jeans]));
  const clearing = clearOutfitWidget();
  await Promise.all([publishing, clearing]);
  await settle();

  expect(mockUpdateSnapshot).toHaveBeenCalledTimes(1);
  expect(lastProps().kind).toBe('empty');
  expect(folderFiles()).toEqual([]);
});

test("a clear doesn't wait for a download in flight, and the publish it overtook writes nothing when it lands", async () => {
  const open = gate('https://signed/blouse');
  const publishing = publishOutfitWidget(input([blouse]));
  await started('https://signed/blouse');

  await clearOutfitWidget();

  expect(mockUpdateSnapshot).toHaveBeenCalledTimes(1);
  expect(lastProps().kind).toBe('empty');
  open();
  await publishing;
  await settle();
  expect(mockUpdateSnapshot).toHaveBeenCalledTimes(1);
  expect(folderFiles()).toEqual([]);
});

test("a publish for an account the store wasn't armed for is dropped, and a clear disarms it", async () => {
  await publishOutfitWidget(input([blouse], 'user-2'));
  expect(mockUpdateSnapshot).not.toHaveBeenCalled();

  await clearOutfitWidget();
  mockUpdateSnapshot.mockClear();
  await publishOutfitWidget(input([blouse]));
  await settle();
  expect(mockUpdateSnapshot).not.toHaveBeenCalled();

  armOutfitWidget('user-2');
  await publishOutfitWidget(input([blouse], 'user-2'));
  expect(lastProps().kind).toBe('outfit');
});

test('a publish that started for one account writes nothing once another is armed', async () => {
  const open = gate('https://signed/blouse');
  const publishing = publishOutfitWidget(input([blouse]));
  await started('https://signed/blouse');

  armOutfitWidget('user-2');
  open();
  await publishing;

  expect(mockUpdateSnapshot).not.toHaveBeenCalled();
});

test('an outfit with no piece left shows the empty state and drops every copy', async () => {
  await publishOutfitWidget(input([blouse, jeans]));
  mockLocale = 'en';

  await publishOutfitWidget({ ...input([]), locale: 'es' });

  expect(lastProps()).toMatchObject({ kind: 'empty', message: 'Abrir Dressing Room', photos: [] });
  expect(folderFiles()).toEqual([]);
});

test("a snapshot that couldn't be written keeps the copies the widget still shows", async () => {
  await publishOutfitWidget(input([blouse]));
  mockUpdateSnapshot.mockImplementationOnce(() => {
    throw new Error('widget busy');
  });

  await publishOutfitWidget(input([sneakers]));

  expect(folderFiles()).toEqual([`${FOLDER}/blouse-id-1.webp`, `${FOLDER}/sneakers-id-1.webp`]);
});

test('neither call throws when the widget or the files fail', async () => {
  mockUpdateSnapshot.mockImplementation(() => {
    throw new Error('no widget module');
  });

  await expect(publishOutfitWidget(input([blouse]))).resolves.toBeUndefined();
  await expect(clearOutfitWidget()).resolves.toBeUndefined();
  await settle();
  expect(folderFiles()).toEqual([]);
});
