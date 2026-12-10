import { signedPhotoUrls } from '../../closet/garmentRepository';
import { downloadWishlistPhoto } from '../wishlistPhoto';

const mockDownload = jest.fn();
jest.mock('expo-file-system', () => {
  class FakeFile {
    static downloadFileAsync = (...args: unknown[]): unknown => mockDownload(...args);
    exists = false;
    uri: string;
    constructor(_parent: unknown, name: string) {
      this.uri = `file:///cache/${name}`;
    }
  }
  return { File: FakeFile, Paths: { cache: {} } };
});
jest.mock('../../closet/garmentRepository', () => ({ signedPhotoUrls: jest.fn() }));
jest.mock('../wishlistRepository', () => ({ wishlistPhotoPath: () => 'user-1/wishlist/item-1/full.webp' }));

const ITEM = { id: 'item-1', user_id: 'user-1' };

test('downloads the signed photo into the cache', async () => {
  jest.mocked(signedPhotoUrls).mockResolvedValue(new Map([['user-1/wishlist/item-1/full.webp', 'https://signed']]));
  mockDownload.mockImplementation((_url: string, target: unknown) => Promise.resolve(target));
  expect(await downloadWishlistPhoto(ITEM)).toBe('file:///cache/wishlist-item-1.webp');
});

test('answers null when there is no photo to sign, and throws when signing fails', async () => {
  jest.mocked(signedPhotoUrls).mockResolvedValueOnce(new Map());
  expect(await downloadWishlistPhoto(ITEM)).toBeNull();
  jest.mocked(signedPhotoUrls).mockRejectedValueOnce(new Error('offline'));
  await expect(downloadWishlistPhoto(ITEM)).rejects.toThrow('offline');
});
