// "Should I buy it?": take a photo or pick one, then the verdict, the duplicates, the new outfits and
// "Add to my closet". Rendered directly with the picker, the photo preparation and the call mocked.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { AccessibilityInfo, Alert } from 'react-native';

import BuyCheckScreen from '../app/buy-check';
import { checkPurchase, type BuyCheckResponse } from '../buyCheck/buyCheckClient';
import type { Garment } from '../closet/garmentRepository';
import { deletePhoto, prepareCheckPhoto, prepareWishlistPhoto } from '../closet/upload/preparePhoto';
import { garment } from '../test/garmentFixture';
import { kvRemove } from '../lib/kv';
import { resetAuth, setAuth } from '../test/authMock';
import { fetchQuotaStatus } from '../quota/quotaClient';
import { forgetQuota } from '../quota/quotaStore';
import { quotaStatus } from '../test/quotaFixture';
import { saveToWishlist } from '../wishlist/pendingSaves';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quota/quotaClient', () => require('../test/quotaClientMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../auth/AuthProvider', () => require('../test/authMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('react-native-reanimated', () => require('../test/reanimatedMock'));
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useIsFocused: () => true }));
const mockLocales = { tags: ['en-US'] };
jest.mock('expo-localization', () => ({
  getLocales: () => mockLocales.tags.map((languageTag) => ({ languageTag, languageCode: languageTag.slice(0, 2), currencyCode: 'USD' })),
}));
jest.mock('expo-image-picker', () => ({
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
}));
jest.mock('../lib/supabase', () => ({ supabase: {} }));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-11-21' }));
jest.mock('../closet/photoCache', () => ({ isCacheCopy: (uri: string) => uri.startsWith('file:///cache/') }));
jest.mock('../closet/upload/preparePhoto', () => ({
  prepareCheckPhoto: jest.fn(),
  prepareWishlistPhoto: jest.fn(),
  deletePhoto: jest.fn(),
}));
jest.mock('../wishlist/wishlistRepository', () => ({ NOTE_MAX: 200 }));
jest.mock('../wishlist/pendingSaves', () => ({ saveToWishlist: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => `item-${String((mockIds.next += 1))}`) }));
const mockIds = { next: 0 };
jest.mock('../buyCheck/buyCheckClient', () => ({ ...jest.requireActual<object>('../buyCheck/buyCheckClient'), checkPurchase: jest.fn() }));
const mockEnqueue = jest.fn<number, [readonly string[]]>();
jest.mock('../closet/UploadQueueProvider', () => ({ useUploadQueue: () => ({ enqueue: mockEnqueue }) }));

const OWNED = '00000000-0000-4000-8000-000000000008';
const SIMILAR = '00000000-0000-4000-8000-000000000009';
const mockCloset: { garments: Garment[] } = { garments: [] };
jest.mock('../closet/ClosetProvider', () => ({
  useCloset: () => ({ garments: mockCloset.garments, thumbUrls: new Map<string, string>(), status: 'ready' }),
}));

const ITEM = {
  category: 'jeans',
  colors: ['navy'],
  pattern: 'solid',
  material: 'denim',
  formality: 2,
  seasons: ['autumn'],
  warmth: 2,
  fit: 'regular',
  occasions: ['university'],
} as const;

const result = (overrides: Partial<Extract<BuyCheckResponse, { kind: 'ok' }>> = {}): BuyCheckResponse => ({
  kind: 'ok',
  item: { ...ITEM, colors: [...ITEM.colors], seasons: [...ITEM.seasons], occasions: [...ITEM.occasions] },
  duplicates: [],
  newOutfits: 12,
  verdict: 'buy',
  ...overrides,
});

const PICKED = 'file:///cache/ImagePicker/picked.jpg';
const SHOT = 'file:///cache/ImagePicker/shot.jpg';
/** A picker that hands back the gallery's own file: never the app's to delete. */
const ORIGINAL = 'file:///storage/emulated/0/DCIM/Camera/piece.jpg';

const mockedCheck = jest.mocked(checkPurchase);
const mockedPrepare = jest.mocked(prepareCheckPhoto);
const mockedLibrary = jest.mocked(ImagePicker.launchImageLibraryAsync);
const mockedCamera = jest.mocked(ImagePicker.launchCameraAsync);
const mockedPermission = jest.mocked(ImagePicker.requestCameraPermissionsAsync);
const mockedPush = jest.mocked(router.push);
const mockedDelete = jest.mocked(deletePhoto);

const picked = (uri: string): ImagePicker.ImagePickerResult => ({ canceled: false, assets: [{ uri, width: 3000, height: 4000 }] });

beforeEach(() => {
  resetAuth();
  kvRemove('buyCheckIntro.user-1');
  kvRemove('buyCheckIntro.user-2');
  forgetQuota();
  jest.mocked(fetchQuotaStatus).mockReset().mockReturnValue(new Promise(() => undefined));
  jest.clearAllMocks();
  mockLocales.tags = ['en-US'];
  mockCloset.garments = [
    garment({ id: OWNED, category: 'jeans', colors: ['navy'] }),
    garment({ id: SIMILAR, category: 'jeans', colors: ['light_blue', 'navy'] }),
  ];
  mockedLibrary.mockResolvedValue(picked(PICKED));
  mockedCamera.mockResolvedValue(picked(SHOT));
  mockedPermission.mockResolvedValue({ granted: true } as ImagePicker.CameraPermissionResponse);
  mockedPrepare.mockResolvedValue('UklGRg==');
  mockedCheck.mockResolvedValue({ ok: true, result: result() });
  mockEnqueue.mockReturnValue(1);
  mockIds.next = 0;
  jest.mocked(prepareWishlistPhoto).mockResolvedValue({ fullUri: 'file:///cache/full.webp', thumbUri: 'file:///cache/thumb.webp' });
  jest.mocked(saveToWishlist).mockResolvedValue({ ok: true });
});

async function fromGallery(): Promise<void> {
  await fireEvent.press(screen.getByRole('button', { name: 'From gallery' }));
}

test('explains the check and that the photo is kept only when saved, with both ways to add a photo', async () => {
  await render(<BuyCheckScreen />);
  expect(screen.getByRole('header', { name: 'Should I buy it?' })).toBeOnTheScreen();
  expect(
    screen.getByText('The app keeps the photo only if you save it to your wishlist; Anthropic handles it under its own retention rules.'),
  ).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Take a photo' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'From gallery' })).toBeOnTheScreen();
});

test('a gallery photo is prepared on the device, then sent with the local day and the language', async () => {
  await render(<BuyCheckScreen />);
  await fromGallery();

  expect(mockedLibrary).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ['images'], allowsMultipleSelection: false }));
  expect(mockedPrepare).toHaveBeenCalledWith(PICKED);
  expect(mockedCheck).toHaveBeenCalledWith({ image: 'UklGRg==', date: '2026-11-21', language: 'en' });
  expect(await screen.findByText('This would open 12 new outfits')).toBeOnTheScreen();
  expect(screen.getByText('Looks like: Jeans · Navy')).toBeOnTheScreen();
  expect(screen.getByText('12 new outfits with your closet')).toBeOnTheScreen();
});

test('a camera shot asks for the camera first, then checks the shot', async () => {
  await render(<BuyCheckScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Take a photo' }));

  expect(mockedPermission).toHaveBeenCalled();
  expect(mockedCamera).toHaveBeenCalled();
  await waitFor(() => {
    expect(mockedPrepare).toHaveBeenCalledWith(SHOT);
  });
});

test('without camera access it says so and never opens the camera', async () => {
  mockedPermission.mockResolvedValue({ granted: false } as ImagePicker.CameraPermissionResponse);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await render(<BuyCheckScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Take a photo' }));

  expect(alert).toHaveBeenCalledWith('Allow camera access in Settings to take a photo, or pick one from your gallery.');
  expect(mockedCamera).not.toHaveBeenCalled();
  expect(mockedCheck).not.toHaveBeenCalled();
  alert.mockRestore();
});

test('a canceled picker leaves the screen as it was', async () => {
  mockedLibrary.mockResolvedValue({ canceled: true, assets: null });
  await render(<BuyCheckScreen />);
  await fromGallery();

  expect(mockedPrepare).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'From gallery' })).toBeOnTheScreen();
});

test('a duplicate: the friendly line, its thumbnails open the garment, and the count', async () => {
  mockedCheck.mockResolvedValue({ ok: true, result: result({ duplicates: [{ id: OWNED }, { id: SIMILAR }], newOutfits: 1, verdict: 'skip' }) });
  await render(<BuyCheckScreen />);
  await fromGallery();

  expect(await screen.findByText('You already have something very similar')).toBeOnTheScreen();
  expect(screen.getByText('1 new outfit with your closet')).toBeOnTheScreen();
  expect(screen.getByRole('header', { name: 'Similar in your closet' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('link', { name: 'Open Jeans · Light blue' }));
  expect(mockedPush).toHaveBeenCalledWith(`/garment/${SIMILAR}`);
});

test('a duplicate no longer in the closet is left out', async () => {
  mockedCheck.mockResolvedValue({ ok: true, result: result({ duplicates: [{ id: '00000000-0000-4000-8000-0000000000ff' }], verdict: 'think' }) });
  await render(<BuyCheckScreen />);
  await fromGallery();

  expect(await screen.findByText('Think it over before buying')).toBeOnTheScreen();
  expect(screen.queryByRole('header', { name: 'Similar in your closet' })).toBeNull();
});

test('"Add to my closet" sends the same photo through the upload queue once', async () => {
  await render(<BuyCheckScreen />);
  await fromGallery();
  await fireEvent.press(await screen.findByRole('button', { name: 'Add to my closet' }));

  expect(mockEnqueue).toHaveBeenCalledTimes(1);
  expect(mockEnqueue).toHaveBeenCalledWith([PICKED]);
  expect(screen.getByText("Added: it's on its way to your closet.")).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Add to my closet' })).toBeNull();
});

test('a photo the queue could not take is not shown as added, and Add stays', async () => {
  mockEnqueue.mockReturnValue(0);
  await render(<BuyCheckScreen />);
  await fromGallery();
  await fireEvent.press(await screen.findByRole('button', { name: 'Add to my closet' }));

  expect(mockEnqueue).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Added: it's on its way to your closet.")).toBeNull();
  expect(screen.getByRole('button', { name: 'Add to my closet' })).toBeOnTheScreen();
});

async function fromCamera(): Promise<void> {
  await fireEvent.press(screen.getByRole('button', { name: 'Take a photo' }));
  await screen.findByText('This would open 12 new outfits');
}

test('"Check another" deletes the camera shot from the cache', async () => {
  await render(<BuyCheckScreen />);
  await fromCamera();
  expect(mockedDelete).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('button', { name: 'Check another' }));
  expect(mockedDelete).toHaveBeenCalledWith(SHOT);
});

test('leaving the screen deletes the camera shot, added or not (the queue keeps its own copy)', async () => {
  const first = await render(<BuyCheckScreen />);
  await fromCamera();
  await first.unmount();
  expect(mockedDelete).toHaveBeenCalledWith(SHOT);

  mockedDelete.mockClear();
  const second = await render(<BuyCheckScreen />);
  await fromCamera();
  await fireEvent.press(screen.getByRole('button', { name: 'Add to my closet' }));
  expect(mockEnqueue).toHaveBeenCalledWith([SHOT]);
  await second.unmount();
  expect(mockedDelete).toHaveBeenCalledWith(SHOT);
});

test('a camera shot the device cannot decode is deleted at once', async () => {
  mockedPrepare.mockRejectedValue(new Error('decode failed'));
  await render(<BuyCheckScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Take a photo' }));

  expect(await screen.findByText("Couldn't open that photo. Try another one.")).toBeOnTheScreen();
  expect(mockedDelete).toHaveBeenCalledWith(SHOT);
});

test('a gallery pick: the picker’s copy in the cache is deleted, an original outside it never is', async () => {
  const view = await render(<BuyCheckScreen />);
  await fromGallery();
  await fireEvent.press(await screen.findByRole('button', { name: 'Check another' }));
  expect(mockedDelete).toHaveBeenCalledWith(PICKED);
  await view.unmount();

  mockedDelete.mockClear();
  mockedLibrary.mockResolvedValue(picked(ORIGINAL));
  const again = await render(<BuyCheckScreen />);
  await fromGallery();
  await fireEvent.press(await screen.findByRole('button', { name: 'Check another' }));
  await again.unmount();
  expect(mockedDelete).not.toHaveBeenCalled();
});

test('"Check another" goes back to the start without keeping the result', async () => {
  await render(<BuyCheckScreen />);
  await fromGallery();
  await fireEvent.press(await screen.findByRole('button', { name: 'Check another' }));

  expect(screen.queryByText('This would open 12 new outfits')).toBeNull();
  expect(screen.getByRole('button', { name: 'From gallery' })).toBeOnTheScreen();
});

test('a photo that is not clothing says so', async () => {
  mockedCheck.mockResolvedValue({ ok: true, result: { kind: 'not_garment' } });
  await render(<BuyCheckScreen />);
  await fromGallery();

  expect(await screen.findByText("That doesn't look like clothing. Try a photo of just the piece.")).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Add to my closet' })).toBeNull();
});

test('over the quota there is no retry', async () => {
  mockedCheck.mockResolvedValue({ ok: false, error: 'over_quota' });
  await render(<BuyCheckScreen />);
  await fromGallery();

  expect(await screen.findByText("You've used today's checks. They reset at midnight.")).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

test('offline, "Try again" resends the same prepared photo without picking again', async () => {
  mockedCheck.mockResolvedValueOnce({ ok: false, error: 'network' });
  await render(<BuyCheckScreen />);
  await fromGallery();

  expect(await screen.findByText("Couldn't reach the AI. Check your internet and try again.")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('This would open 12 new outfits')).toBeOnTheScreen();
  expect(mockedLibrary).toHaveBeenCalledTimes(1);
  expect(mockedPrepare).toHaveBeenCalledTimes(1);
  expect(mockedCheck).toHaveBeenCalledTimes(2);
});

test('a photo that cannot be read on the device is never sent', async () => {
  mockedPrepare.mockRejectedValue(new Error('decode failed'));
  await render(<BuyCheckScreen />);
  await fromGallery();

  expect(await screen.findByText("Couldn't open that photo. Try another one.")).toBeOnTheScreen();
  expect(mockedCheck).not.toHaveBeenCalled();
});

test('in Spanish', async () => {
  mockLocales.tags = ['es-CO'];
  mockedCheck.mockResolvedValue({ ok: true, result: result({ duplicates: [{ id: OWNED }], newOutfits: 2, verdict: 'skip' }) });
  await render(<BuyCheckScreen />);
  expect(screen.getByRole('header', { name: '¿Lo compro?' })).toBeOnTheScreen();
  expect(
    screen.getByText('La app conserva la foto solo si la guardas en tu lista de deseos; Anthropic la trata según sus propias reglas de conservación.'),
  ).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'De la galería' }));

  expect(mockedCheck).toHaveBeenCalledWith(expect.objectContaining({ language: 'es' }));
  expect(await screen.findByText('Ya tienes algo muy parecido')).toBeOnTheScreen();
  expect(screen.getByText('2 outfits nuevos con tu clóset')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Agregar a mi clóset' })).toBeOnTheScreen();
});

test('how many checks are left once few are', async () => {
  jest.mocked(fetchQuotaStatus).mockResolvedValue(quotaStatus({ buy_check: { used: 4, limit: 5, resetsAt: null } }));
  await render(<BuyCheckScreen />);
  expect(await screen.findByText('1 of 5 left today')).toBeOnTheScreen();
});

test('the first open explains what the check tells you, once per account', async () => {
  const line = 'It tells you whether a piece adds new outfits or repeats one you already have.';
  const first = await render(<BuyCheckScreen />);
  expect(screen.getByText(line)).toBeOnTheScreen();
  await first.unmount();

  const second = await render(<BuyCheckScreen />);
  expect(screen.queryByText(line)).toBeNull();
  await second.unmount();

  setAuth({ userId: 'user-2' });
  await render(<BuyCheckScreen />);
  expect(screen.getByText(line)).toBeOnTheScreen();
});

describe('saving to the wishlist', () => {
  const press = async (name: string): Promise<void> => {
    await fireEvent.press(screen.getByRole('button', { name }));
  };

  async function openSheet(): Promise<void> {
    await render(<BuyCheckScreen />);
    await fromGallery();
    await fireEvent.press(await screen.findByRole('button', { name: 'Save to wishlist' }));
  }

  test('the first screen links to the wishlist', async () => {
    await render(<BuyCheckScreen />);
    await fireEvent.press(screen.getByRole('link', { name: 'See your wishlist' }));
    expect(mockedPush).toHaveBeenCalledWith('/wishlist');
  });

  test('keeps the check with the price, brand and note given, then links to the list', async () => {
    mockedCheck.mockResolvedValue({ ok: true, result: result({ verdict: 'skip', newOutfits: 2, duplicates: [{ id: OWNED }] }) });
    await openSheet();
    await fireEvent.changeText(screen.getByLabelText('Price (optional)'), '49.99');
    await fireEvent.changeText(screen.getByLabelText('Brand (optional)'), ' Acme ');
    await fireEvent.changeText(screen.getByLabelText('Note (optional)'), 'Wait for the sale');
    await press('Save');

    expect(prepareWishlistPhoto).toHaveBeenCalledWith(PICKED);
    expect(saveToWishlist).toHaveBeenCalledWith(
      'user-1',
      'item-1',
      { attributes: ITEM, verdict: 'skip', newOutfits: 2, duplicateIds: [OWNED], price: 49.99, currency: 'USD', brand: 'Acme', note: 'Wait for the sale' },
      { fullUri: 'file:///cache/full.webp', thumbUri: 'file:///cache/thumb.webp' },
    );
    expect(await screen.findByText('Saved to your wishlist.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Save to wishlist' })).toBeNull();
    expect(mockedDelete).toHaveBeenCalledWith('file:///cache/full.webp');
    expect(mockedDelete).toHaveBeenCalledWith('file:///cache/thumb.webp');
    await fireEvent.press(screen.getByRole('link', { name: 'See your wishlist' }));
    expect(mockedPush).toHaveBeenCalledWith('/wishlist');
  });

  test('the result and a failure are announced', async () => {
    const announced = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    jest.mocked(saveToWishlist).mockResolvedValueOnce({ ok: false, error: 'full', settled: true });
    await openSheet();
    await press('Save');
    expect(announced).toHaveBeenLastCalledWith('Your wishlist has 200 pieces. Remove some to save more.');
    await press('Save');
    expect(announced).toHaveBeenLastCalledWith('Saved to your wishlist.');
    announced.mockRestore();
  });

  test('the note’s hint, in Spanish', async () => {
    mockLocales.tags = ['es-CO'];
    await render(<BuyCheckScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'De la galería' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Guardar en deseos' }));
    expect(screen.getByText('Dónde la viste o qué estás esperando, como una oferta')).toBeOnTheScreen();
  });

  test('every field is optional, and a price that is no number blocks Save', async () => {
    await openSheet();
    await fireEvent.changeText(screen.getByLabelText('Price (optional)'), 'cheap');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Price (optional)'), '');
    await press('Save');
    expect(saveToWishlist).toHaveBeenCalledWith('user-1', 'item-1', expect.objectContaining({ price: null, currency: null, brand: null, note: null }), expect.anything());
  });

  test('a full list says so, and a retry saves under the same id', async () => {
    jest.mocked(saveToWishlist).mockResolvedValueOnce({ ok: false, error: 'full', settled: true });
    await openSheet();
    await press('Save');
    expect(await screen.findByText('Your wishlist has 200 pieces. Remove some to save more.')).toBeOnTheScreen();
    await press('Save');
    expect(jest.mocked(saveToWishlist).mock.calls.map(([, id]) => id)).toEqual(['item-1', 'item-1']);
    expect(await screen.findByText('Saved to your wishlist.')).toBeOnTheScreen();
  });

  test('the sheet stays until the save answers, so its result never lands on another check', async () => {
    let finish: (value: { ok: false; error: 'network'; settled: false }) => void = () => undefined;
    jest.mocked(saveToWishlist).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await openSheet();
    await press('Save');
    await press('Cancel');
    expect(screen.getByTestId('wishlist-save')).toBeOnTheScreen();
    await act(async () => {
      finish({ ok: false, error: 'network', settled: false });
      await Promise.resolve();
    });
    expect(screen.getByText("Couldn't save the change. Check your internet and try again.")).toBeOnTheScreen();
    await press('Cancel');
    expect(screen.queryByTestId('wishlist-save')).toBeNull();
  });

  test('a photo that can’t be prepared saves nothing', async () => {
    jest.mocked(prepareWishlistPhoto).mockRejectedValue(new Error('decode failed'));
    await openSheet();
    await press('Save');
    expect(await screen.findByText("Couldn't prepare the photo. Try again.")).toBeOnTheScreen();
    expect(saveToWishlist).not.toHaveBeenCalled();
  });

  test('something that is no garment can’t be saved', async () => {
    mockedCheck.mockResolvedValue({ ok: true, result: { kind: 'not_garment' } });
    await render(<BuyCheckScreen />);
    await fromGallery();
    expect(await screen.findByText(/doesn't look like clothing/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Save to wishlist' })).toBeNull();
  });
});
