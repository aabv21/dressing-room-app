// The wishlist: the saved checks, checking one again, turning one into a garment and removing one.
// Rendered directly with the repository, the check, the download and the upload queue mocked.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import WishlistScreen from '../app/wishlist';
import { recheckWishlistItem } from '../buyCheck/buyCheckClient';
import type { GarmentDetails } from '../closet/garmentDetails';
import { deletePhoto } from '../closet/upload/preparePhoto';
import { kvRemove } from '../lib/kv';
import { forgetQuota } from '../quota/quotaStore';
import { resetAuth } from '../test/authMock';
import { wishlistItem } from '../test/wishlistFixture';
import { detailsFromWishlist } from '../wishlist/boughtDetails';
import { downloadWishlistPhoto } from '../wishlist/wishlistPhoto';
import { listWishlist, removeWishlistItem } from '../wishlist/wishlistRepository';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quota/quotaClient', () => require('../test/quotaClientMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../auth/AuthProvider', () => require('../test/authMock'));
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useIsFocused: () => true }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', currencyCode: 'USD' }] }));
jest.mock('../lib/supabase', () => ({ supabase: {} }));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-12-10' }));
jest.mock('../closet/upload/preparePhoto', () => ({ deletePhoto: jest.fn() }));
jest.mock('../closet/garmentRepository', () => ({ signedPhotoUrls: jest.fn(() => Promise.resolve(new Map())) }));
jest.mock('../buyCheck/buyCheckClient', () => ({ recheckWishlistItem: jest.fn() }));
jest.mock('../wishlist/wishlistPhoto', () => ({ downloadWishlistPhoto: jest.fn() }));
jest.mock('../wishlist/wishlistRepository', () => ({
  listWishlist: jest.fn(),
  removeWishlistItem: jest.fn(),
  wishlistPhotoPath: (userId: string, id: string, variant: string) => `${userId}/wishlist/${id}/${variant}.webp`,
}));
const mockEnqueue = jest.fn<number, [readonly string[], GarmentDetails | null]>();
jest.mock('../closet/UploadQueueProvider', () => ({ useUploadQueue: () => ({ enqueue: mockEnqueue }) }));

const JEANS = wishlistItem({ price: 49.99, currency: 'USD', brand: 'Acme', note: 'Wait for the sale' });
const PHOTO = 'file:///cache/wishlist-item-1.webp';

beforeEach(() => {
  jest.clearAllMocks();
  resetAuth();
  forgetQuota();
  kvRemove('wishlistBought.user-1');
  jest.mocked(listWishlist).mockResolvedValue([JEANS]);
  jest.mocked(removeWishlistItem).mockResolvedValue({ ok: true });
  jest.mocked(downloadWishlistPhoto).mockResolvedValue(PHOTO);
  mockEnqueue.mockReturnValue(1);
});

async function open(): Promise<void> {
  await render(<WishlistScreen />);
  await screen.findByText('Jeans · Navy');
}
const press = async (name: string): Promise<void> => {
  await fireEvent.press(screen.getByRole('button', { name }));
};

test('lists each saved piece with its result, price, note and when it was checked', async () => {
  await open();
  expect(screen.getByText('Think it over')).toBeOnTheScreen();
  expect(screen.getByText('6 new outfits')).toBeOnTheScreen();
  expect(screen.getByText('$49.99')).toBeOnTheScreen();
  expect(screen.getByText('Wait for the sale')).toBeOnTheScreen();
  expect(screen.getByText('Checked Dec 1')).toBeOnTheScreen();
});

test('an empty list says how to fill it', async () => {
  jest.mocked(listWishlist).mockResolvedValue([]);
  await render(<WishlistScreen />);
  expect(await screen.findByText('Nothing saved yet. After a check, tap Save to wishlist.')).toBeOnTheScreen();
});

test('a list that can’t load offers a retry', async () => {
  jest.mocked(listWishlist).mockRejectedValueOnce(new Error('offline'));
  await render(<WishlistScreen />);
  expect(await screen.findByText("Couldn't load your wishlist. Check your internet and try again.")).toBeOnTheScreen();
  await press('Try again');
  expect(await screen.findByText('Jeans · Navy')).toBeOnTheScreen();
});

describe('Check again', () => {
  test('compares the piece with today’s closet and shows the new result', async () => {
    jest.mocked(recheckWishlistItem).mockResolvedValue({
      ok: true,
      result: { kind: 'ok', item: detailsFromWishlist(JEANS).attributes ?? never(), verdict: 'buy', newOutfits: 14, duplicates: [] },
    });
    await open();
    await press('Check again, Jeans · Navy');
    expect(recheckWishlistItem).toHaveBeenCalledWith({ id: 'item-1', date: '2026-12-10', language: 'en' });
    expect(await screen.findByText('Worth buying')).toBeOnTheScreen();
    expect(screen.getByText('14 new outfits')).toBeOnTheScreen();
  });

  test('over the daily checks keeps the old result and says so', async () => {
    jest.mocked(recheckWishlistItem).mockResolvedValue({ ok: false, error: 'over_quota' });
    await open();
    await press('Check again, Jeans · Navy');
    expect(await screen.findByText("You've used today's checks. They reset at midnight.")).toBeOnTheScreen();
    expect(screen.getByText('Think it over')).toBeOnTheScreen();
  });

  test('a piece removed on another phone leaves the list', async () => {
    jest.mocked(recheckWishlistItem).mockResolvedValue({ ok: false, error: 'not_found' });
    await open();
    await press('Check again, Jeans · Navy');
    expect(screen.queryByText('Jeans · Navy')).toBeNull();
  });
});

describe('I bought it', () => {
  test('sends the photo through the upload queue with what the check knew, then removes the item', async () => {
    await open();
    await press('I bought it, Jeans · Navy');
    expect(mockEnqueue).toHaveBeenCalledWith([PHOTO], detailsFromWishlist(JEANS));
    expect(removeWishlistItem).toHaveBeenCalledWith('user-1', 'item-1');
    expect(deletePhoto).toHaveBeenCalledWith(PHOTO);
    expect(await screen.findByText("Added: it's on its way to your closet.")).toBeOnTheScreen();
    expect(screen.queryByText('Jeans · Navy')).toBeNull();
  });

  test('tapped twice, it adds one garment', async () => {
    await open();
    const button = screen.getByRole('button', { name: 'I bought it, Jeans · Navy' });
    await act(async () => {
      void fireEvent.press(button);
      void fireEvent.press(button);
      await Promise.resolve();
    });
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
  });

  test('without the photo, nothing is added or removed', async () => {
    jest.mocked(downloadWishlistPhoto).mockRejectedValue(new Error('offline'));
    await open();
    await press('I bought it, Jeans · Navy');
    expect(await screen.findByText("Couldn't get its photo. Check your internet and try again.")).toBeOnTheScreen();
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(removeWishlistItem).not.toHaveBeenCalled();
  });

  test('a photo the queue couldn’t take keeps the item', async () => {
    mockEnqueue.mockReturnValue(0);
    await open();
    await press('I bought it, Jeans · Navy');
    expect(removeWishlistItem).not.toHaveBeenCalled();
    expect(screen.getByText('Jeans · Navy')).toBeOnTheScreen();
  });

  test('added but not removed, it can only be removed, also after reopening the screen', async () => {
    jest.mocked(removeWishlistItem).mockResolvedValueOnce({ ok: false, error: 'network' });
    await open();
    await press('I bought it, Jeans · Navy');
    const notice = "It's on its way to your closet, but couldn't leave the wishlist. Try Remove again.";
    expect(await screen.findByText(notice)).toBeOnTheScreen();
    await screen.unmount();

    await open();
    expect(screen.getByText(notice)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'I bought it, Jeans · Navy' })).toBeNull();
    await press('Remove, Jeans · Navy');
    expect(removeWishlistItem).toHaveBeenCalledTimes(2);
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Jeans · Navy')).toBeNull();
  });
});

test('Remove asks first, then deletes the item', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await open();
  await press('Remove, Jeans · Navy');
  expect(removeWishlistItem).not.toHaveBeenCalled();
  const buttons: AlertButton[] = alert.mock.calls[0]?.[2] ?? [];
  await act(async () => {
    buttons.find(({ style }) => style === 'destructive')?.onPress?.();
    await Promise.resolve();
  });
  expect(removeWishlistItem).toHaveBeenCalledWith('user-1', 'item-1');
  expect(screen.queryByText('Jeans · Navy')).toBeNull();
  alert.mockRestore();
});

test('goes back', async () => {
  await open();
  await press('Back');
  expect(router.back).toHaveBeenCalled();
});

function never(): never {
  throw new Error('the fixture has every attribute');
}
