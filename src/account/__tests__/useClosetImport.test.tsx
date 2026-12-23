// The import screen's flow: pick, read and check the file, preview, import, report; the picker, the
// picked file and the run are mocked, the reader and the manifest's checks are real.
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../../auth/AuthProvider', () => require('../../test/authMock'));
jest.mock('../../lib/supabase', () => ({ supabase: {} }));
const mockEnqueuePrepared = jest.fn(() => Promise.resolve());
jest.mock('../../closet/UploadQueueProvider', () => ({ useUploadQueue: () => ({ enqueuePrepared: mockEnqueuePrepared }) }));
const mockRefresh = jest.fn(() => Promise.resolve());
jest.mock('../../closet/ClosetProvider', () => ({ useCloset: () => ({ refresh: mockRefresh }) }));
const mockPicked = { bytes: new Uint8Array() as Uint8Array, closed: 0, discarded: [] as string[], openFails: false };
jest.mock('../archiveFiles', () => ({
  openPickedArchive: () => {
    if (mockPicked.openFails) throw new Error('could not open');
    return mockOpened();
  },
  discardPicked: (uri: string) => {
    mockPicked.discarded.push(uri);
  },
  decodeManifest: (bytes: Uint8Array) => Promise.resolve(new TextDecoder().decode(bytes)),
}));
function mockOpened(): { size: number; read: (offset: number, length: number) => Promise<Uint8Array>; close: () => void } {
  return {
    size: mockPicked.bytes.length,
    read: (offset: number, length: number) => Promise.resolve(mockPicked.bytes.slice(offset, offset + length)),
    close: () => {
      mockPicked.closed += 1;
    },
  };
}
jest.mock('../closetImport', () => ({ runImport: jest.fn() }));

import { act, renderHook } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';

import { exportFixture } from '../../test/exportFixture';
import { resetAuth } from '../../test/authMock';
import { kvGet, kvSet } from '../../lib/kv';
import { buildManifest, MANIFEST_NAME } from '../archiveManifest';
import { runImport, type ImportReport } from '../closetImport';
import { useClosetImport } from '../useClosetImport';
import { ZipWriter } from '../zipWriter';

const mockedPick = jest.mocked(DocumentPicker.getDocumentAsync);
const mockedRun = jest.mocked(runImport);
const PICKED = 'file:///cache/DocumentPicker/abc.zip';
const REPORT: ImportReport = { added: { garments: 3, outfits: 3, wears: 2, plans: 1, trips: 1, wishlist: 1 }, alreadyThere: 0, skipped: 0 };

async function zipOf(entries: [string, Uint8Array][]): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = new ZipWriter({ write: (bytes) => Promise.resolve(void chunks.push(bytes.slice())) }, new Date());
  for (const [name, data] of entries) await writer.add(name, data);
  await writer.finish();
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

async function exportZip(change: Record<string, unknown> = {}): Promise<Uint8Array> {
  const { manifest, downloads } = buildManifest(exportFixture());
  return zipOf([
    [MANIFEST_NAME, new TextEncoder().encode(JSON.stringify({ ...manifest, ...change }))],
    ...downloads.map(({ entry }): [string, Uint8Array] => [entry, new Uint8Array([1, 2, 3])]),
  ]);
}

function picks(size?: number): void {
  mockedPick.mockResolvedValueOnce({
    canceled: false,
    assets: [{ uri: PICKED, name: 'dressing-room-export-2026-12-11.zip', lastModified: 0, mimeType: 'application/zip', ...(size === undefined ? {} : { size }) }],
  });
}

async function choose(result: { current: ReturnType<typeof useClosetImport> }): Promise<void> {
  await act(async () => {
    result.current.choose();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  resetAuth({ userId: 'user-1' });
  mockPicked.closed = 0;
  mockPicked.discarded = [];
  mockPicked.openFails = false;
});

test('a cancelled picker leaves the screen as it was', async () => {
  mockedPick.mockResolvedValueOnce({ canceled: true, assets: null });
  const { result } = await renderHook(() => useClosetImport());

  await choose(result);

  expect(result.current.phase).toEqual({ kind: 'idle' });
  expect(mockedPick).toHaveBeenCalledWith({ type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'], copyToCacheDirectory: true, multiple: false });
});

test('a valid export shows what it holds before anything is written', async () => {
  mockPicked.bytes = await exportZip();
  picks();
  const { result } = await renderHook(() => useClosetImport());

  await choose(result);

  expect(result.current.phase).toEqual({ kind: 'preview', counts: { garments: 3, outfits: 1, wears: 2, plans: 1, trips: 1, wishlist: 1, photos: 4 }, invalid: 0 });
  expect(mockedRun).not.toHaveBeenCalled();
});

test.each([
  ['a JSON export', () => Promise.resolve(new TextEncoder().encode(JSON.stringify(exportFixture()))), 'import.error.notExport'],
  ['a ZIP of a newer format', () => exportZip({ formatVersion: 3 }), 'import.error.newerVersion'],
  ['a ZIP whose manifest is not JSON', () => zipOf([[MANIFEST_NAME, new TextEncoder().encode('{not json')]]), 'import.error.notExport'],
  ['a ZIP with a path outside its folder', () => zipOf([[MANIFEST_NAME, new TextEncoder().encode('{}')], ['../evil.webp', new Uint8Array([1])]]), 'import.error.notExport'],
] as const)('%s says why and drops the picked copy', async (_, bytes, message) => {
  mockPicked.bytes = await bytes();
  picks();
  const { result } = await renderHook(() => useClosetImport());

  await choose(result);

  expect(result.current.phase).toEqual({ kind: 'error', message, canRetry: false });
  expect(mockPicked.discarded).toEqual([PICKED]);
  expect(mockPicked.closed).toBe(1);
});

test('a file that cannot be opened says why and still drops the picked copy', async () => {
  picks();
  mockPicked.openFails = true;
  const { result } = await renderHook(() => useClosetImport());

  await choose(result);

  expect(result.current.phase).toEqual({ kind: 'error', message: 'import.error.notExport', canRetry: false });
  expect(mockPicked.discarded).toEqual([PICKED]);
});

test('one import at a time, even from a second screen', async () => {
  mockPicked.bytes = await exportZip();
  let finish: (value: { ok: true; report: ImportReport }) => void = () => undefined;
  mockedRun.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const first = await renderHook(() => useClosetImport());
  const second = await renderHook(() => useClosetImport());
  picks();
  await choose(first.result);
  picks();
  await choose(second.result);

  await act(async () => {
    first.result.current.start();
    second.result.current.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(mockedRun).toHaveBeenCalledTimes(1);
  expect(second.result.current.phase).toEqual({ kind: 'error', message: 'import.error.running', canRetry: true });
  await act(async () => {
    finish({ ok: true, report: REPORT });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(first.result.current.phase).toEqual({ kind: 'done', report: REPORT });
});

test("a finished run's saved state is cleared, so the same file imported again starts over", async () => {
  mockPicked.bytes = await exportZip();
  picks();
  mockedRun.mockImplementationOnce((_plan, _file, deps) => {
    kvSet('closetImport.user-1', '{}');
    deps.clearState();
    return Promise.resolve({ ok: true, report: REPORT });
  });
  const { result } = await renderHook(() => useClosetImport());
  await choose(result);

  await act(async () => {
    result.current.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(kvGet('closetImport.user-1')).toBeNull();
});

test('a file over the size limit is refused without reading it', async () => {
  picks(3 * 1024 ** 3);
  const { result } = await renderHook(() => useClosetImport());

  await choose(result);

  expect(result.current.phase).toEqual({ kind: 'error', message: 'import.error.tooLarge', canRetry: false });
  expect(mockPicked.closed).toBe(0);
  expect(mockPicked.discarded).toEqual([PICKED]);
});

test('Import runs into this account with its kv state, queues photos through the queue, then reports and cleans up', async () => {
  mockPicked.bytes = await exportZip();
  picks();
  mockedRun.mockImplementationOnce(async (_plan, _file, deps) => {
    deps.onProgress?.(4, 12);
    await deps.queueGarmentPhoto('g-new', { full: new Uint8Array([1]), thumb: new Uint8Array([2]) });
    expect(deps.userId).toBe('user-1');
    expect(await deps.readPhoto(`photos/${exportFixture().photos[0]?.garmentId ?? ''}/full.webp`)).toEqual(new Uint8Array([1, 2, 3]));
    return { ok: true, report: REPORT };
  });
  const { result } = await renderHook(() => useClosetImport());
  await choose(result);

  await act(async () => {
    result.current.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(mockedRun).toHaveBeenCalledWith(expect.objectContaining({ exportedAt: '2026-12-11T10:00:00.000Z' }), expect.stringMatching(/^[0-9a-f]+-\d+$/), expect.anything());
  expect(mockEnqueuePrepared).toHaveBeenCalledWith('g-new', { full: new Uint8Array([1]), thumb: new Uint8Array([2]) });
  expect(result.current.phase).toEqual({ kind: 'done', report: REPORT });
  expect(mockRefresh).toHaveBeenCalled();
  expect(mockPicked.discarded).toEqual([PICKED]);
  expect(mockPicked.closed).toBe(1);
});

test('a network failure keeps the file for Import again, which resumes the same run', async () => {
  mockPicked.bytes = await exportZip();
  picks();
  mockedRun.mockResolvedValueOnce({ ok: false, error: 'network' }).mockResolvedValueOnce({ ok: true, report: REPORT });
  const { result } = await renderHook(() => useClosetImport());
  await choose(result);

  await act(async () => {
    result.current.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(result.current.phase).toEqual({ kind: 'error', message: 'import.error.network', canRetry: true });
  expect(mockPicked.discarded).toEqual([]);
  await act(async () => {
    result.current.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(mockedRun).toHaveBeenCalledTimes(2);
  expect(mockedRun.mock.calls[1]?.[1]).toBe(mockedRun.mock.calls[0]?.[1]);
  expect(result.current.phase).toEqual({ kind: 'done', report: REPORT });
});

test('leaving the screen closes and drops the picked file', async () => {
  mockPicked.bytes = await exportZip();
  picks();
  const { result, unmount } = await renderHook(() => useClosetImport());
  await choose(result);

  await unmount();

  expect(mockPicked.closed).toBe(1);
  expect(mockPicked.discarded).toEqual([PICKED]);
});
