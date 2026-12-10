import { kvGet, kvRemove } from '../../lib/kv';
import { saveToWishlist, sweepPendingSaves } from '../pendingSaves';
import { saveWishlistItem, settleWishlistPhotos, type SaveResult, type WishlistInput } from '../wishlistRepository';

jest.mock('../wishlistRepository', () => ({ saveWishlistItem: jest.fn(), settleWishlistPhotos: jest.fn() }));

const KEY = 'wishlistPending.user-1';
const INPUT = {} as WishlistInput;
const FILES = { fullUri: 'file:///full.webp', thumbUri: 'file:///thumb.webp' };
const save = (id: string): Promise<SaveResult> => saveToWishlist('user-1', id, INPUT, FILES);
const pending = (): unknown => JSON.parse(kvGet(KEY) ?? '[]');

beforeEach(() => {
  jest.resetAllMocks();
  kvRemove(KEY);
  jest.mocked(settleWishlistPhotos).mockResolvedValue(true);
});

test('the item is on record before anything is sent, and off it once saved', async () => {
  jest.mocked(saveWishlistItem).mockImplementation(() => {
    expect(pending()).toEqual(['item-1']);
    return Promise.resolve({ ok: true });
  });
  expect(await save('item-1')).toEqual({ ok: true });
  expect(kvGet(KEY)).toBeNull();
});

test('a failure with a known end leaves no record; an unknown one keeps it, also if the app dies mid-save', async () => {
  jest.mocked(saveWishlistItem).mockResolvedValueOnce({ ok: false, error: 'full', settled: true });
  await save('item-1');
  expect(kvGet(KEY)).toBeNull();
  jest.mocked(saveWishlistItem).mockResolvedValueOnce({ ok: false, error: 'network', settled: false });
  await save('item-1');
  expect(pending()).toEqual(['item-1']);
});

test('a later sweep settles what it can and keeps the rest for next time', async () => {
  jest.mocked(saveWishlistItem).mockResolvedValue({ ok: false, error: 'network', settled: false });
  await save('item-1');
  jest.mocked(settleWishlistPhotos).mockResolvedValue(false);
  await sweepPendingSaves('user-1');
  expect(pending()).toEqual(['item-1']);
  jest.mocked(settleWishlistPhotos).mockResolvedValue(true);
  await sweepPendingSaves('user-1');
  expect(settleWishlistPhotos).toHaveBeenLastCalledWith('user-1', 'item-1');
  expect(kvGet(KEY)).toBeNull();
});

test('the next save sweeps the earlier ones, never its own retry', async () => {
  jest.mocked(saveWishlistItem).mockResolvedValue({ ok: false, error: 'network', settled: false });
  jest.mocked(settleWishlistPhotos).mockResolvedValue(false);
  await save('item-1');
  await save('item-1');
  expect(settleWishlistPhotos).not.toHaveBeenCalled();
  jest.mocked(settleWishlistPhotos).mockResolvedValue(true);
  jest.mocked(saveWishlistItem).mockResolvedValue({ ok: true });
  await save('item-2');
  // The sweep takes the next turn; one more turn shows it done.
  await sweepPendingSaves('user-1');
  expect(settleWishlistPhotos).toHaveBeenCalledWith('user-1', 'item-1');
  expect(settleWishlistPhotos).not.toHaveBeenCalledWith('user-1', 'item-2');
  expect(kvGet(KEY)).toBeNull();
});

test('the user isn’t kept waiting for that cleanup', async () => {
  jest.mocked(saveWishlistItem).mockResolvedValueOnce({ ok: false, error: 'network', settled: false });
  await save('item-1');
  let finish: (settled: boolean) => void = () => undefined;
  jest.mocked(settleWishlistPhotos).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  jest.mocked(saveWishlistItem).mockResolvedValueOnce({ ok: true });
  const late = new Promise((resolve) => {
    setTimeout(() => {
      resolve('still waiting');
    }, 50);
  });
  expect(await Promise.race([save('item-2'), late])).toEqual({ ok: true });
  finish(true);
  await sweepPendingSaves('user-1');
});

test('a sweep waits for a save in progress, so it can’t take away photos still being saved', async () => {
  let finish: (value: SaveResult) => void = () => undefined;
  jest.mocked(saveWishlistItem).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const saving = save('item-1');
  const sweeping = sweepPendingSaves('user-1');
  await Promise.resolve();
  expect(settleWishlistPhotos).not.toHaveBeenCalled();
  finish({ ok: true });
  await Promise.all([saving, sweeping]);
  expect(settleWishlistPhotos).not.toHaveBeenCalled();
});
