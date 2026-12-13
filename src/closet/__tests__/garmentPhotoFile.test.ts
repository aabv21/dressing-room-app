import { downloadGarmentPhoto } from '../garmentPhotoFile';
import { signedPhotoUrls } from '../garmentRepository';

const mockDownload = jest.fn();
const mockDelete = jest.fn();
let mockLeftOver = false;
jest.mock('expo-file-system', () => {
  class FakeFile {
    static downloadFileAsync = (...args: unknown[]): unknown => mockDownload(...args);
    uri: string;
    constructor(_parent: unknown, name: string) {
      this.uri = `file:///cache/${name}`;
    }
    get exists(): boolean {
      return mockLeftOver;
    }
    delete(): void {
      mockDelete(this.uri);
    }
  }
  return { File: FakeFile, Paths: { cache: {} } };
});
jest.mock('../garmentRepository', () => ({
  signedPhotoUrls: jest.fn(),
  garmentPhotoPath: (userId: string, id: string, kind: string) => `${userId}/${id}/${kind}.webp`,
}));

const GARMENT = { id: 'g-1', user_id: 'user-1' };

beforeEach(() => {
  jest.clearAllMocks();
  mockLeftOver = false;
  mockDownload.mockImplementation((_url: string, target: unknown) => Promise.resolve(target));
});

test("downloads the garment's signed full photo into the cache", async () => {
  jest.mocked(signedPhotoUrls).mockResolvedValue(new Map([['user-1/g-1/full.webp', 'https://signed/full']]));

  await expect(downloadGarmentPhoto(GARMENT)).resolves.toBe('file:///cache/garment-edit-g-1.webp');
  expect(signedPhotoUrls).toHaveBeenCalledWith(['user-1/g-1/full.webp']);
  expect(mockDownload).toHaveBeenCalledWith('https://signed/full', expect.objectContaining({ uri: 'file:///cache/garment-edit-g-1.webp' }));
});

test('a copy left by a cut-off download is replaced', async () => {
  mockLeftOver = true;
  jest.mocked(signedPhotoUrls).mockResolvedValue(new Map([['user-1/g-1/full.webp', 'https://signed/full']]));

  await downloadGarmentPhoto(GARMENT);
  expect(mockDelete).toHaveBeenCalledWith('file:///cache/garment-edit-g-1.webp');
});

test('answers null with no photo to sign, and throws when signing fails', async () => {
  jest.mocked(signedPhotoUrls).mockResolvedValueOnce(new Map());
  await expect(downloadGarmentPhoto(GARMENT)).resolves.toBeNull();
  jest.mocked(signedPhotoUrls).mockRejectedValueOnce(new Error('offline'));
  await expect(downloadGarmentPhoto(GARMENT)).rejects.toThrow('offline');
});
