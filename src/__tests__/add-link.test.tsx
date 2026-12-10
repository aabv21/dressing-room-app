// "Add from a store link": paste or share a link, see what the page holds, add it to the closet, or
// fall back to a screenshot. Rendered directly with the call, the photo file and the picker mocked.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';

import AddLinkScreen from '../app/add-link';
import { formatMoney } from '../closet/price';
import { importLink, type ImportLinkResponse, type LinkProduct } from '../linkImport/linkImportClient';
import { deleteLinkPhoto, saveLinkPhoto } from '../linkImport/linkPhoto';
import { fetchQuotaStatus } from '../quota/quotaClient';
import { forgetQuota } from '../quota/quotaStore';
import { holdShare, takeHeldText } from '../share/heldShare';
import { quotaStatus } from '../test/quotaFixture';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quota/quotaClient', () => require('../test/quotaClientMock'));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), navigate: jest.fn() },
  useIsFocused: () => true,
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('../lib/supabase', () => ({ supabase: {} }));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-12-12' }));
jest.mock('../linkImport/linkImportClient', () => ({ ...jest.requireActual<object>('../linkImport/linkImportClient'), importLink: jest.fn() }));
jest.mock('../linkImport/linkPhoto', () => ({ saveLinkPhoto: jest.fn(), deleteLinkPhoto: jest.fn() }));
const mockEnqueue = jest.fn<number, [readonly string[], unknown?]>();
jest.mock('../closet/UploadQueueProvider', () => ({ useUploadQueue: () => ({ enqueue: mockEnqueue }) }));

const LINK = 'https://shop.example/p/brisa';
const PHOTO = 'file:///cache/link-1.webp';
const PICKED = 'file:///cache/ImagePicker/shot.png';

const PRODUCT: LinkProduct = {
  sourceUrl: LINK,
  name: 'Camisa Brisa',
  imageUrl: 'https://cdn.shop.example/brisa.webp',
  price: 129900,
  currency: 'COP',
  brand: 'Acme',
  color: 'Navy',
};
const IMAGE = { data: 'UklGRg==', mediaType: 'image/webp' } as const;
const FOUND: ImportLinkResponse = { kind: 'ok', product: PRODUCT, image: IMAGE };

const mockedImport = jest.mocked(importLink);
const mockedLibrary = jest.mocked(ImagePicker.launchImageLibraryAsync);

beforeEach(() => {
  jest.clearAllMocks();
  forgetQuota();
  jest.mocked(fetchQuotaStatus).mockReset().mockReturnValue(new Promise(() => undefined));
  takeHeldText();
  mockedImport.mockResolvedValue({ ok: true, result: FOUND });
  jest.mocked(saveLinkPhoto).mockResolvedValue(PHOTO);
  mockedLibrary.mockResolvedValue({ canceled: false, assets: [{ uri: PICKED, width: 1080, height: 2400 }] });
  mockEnqueue.mockReturnValue(1);
});

async function findLink(text: string): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText('Product link'), text);
  await fireEvent.press(screen.getByRole('button', { name: 'Find it' }));
}

test('text that is not a link is refused on the phone, without spending a use', async () => {
  await render(<AddLinkScreen />);
  await findLink('camisa azul');

  expect(await screen.findByText('Paste a link that starts with https://.')).toBeTruthy();
  expect(mockedImport).not.toHaveBeenCalled();
});

test('an http or private link is refused on the phone too', async () => {
  await render(<AddLinkScreen />);
  await findLink('http://shop.example/p');

  expect(await screen.findByText("That link can't be opened. Only public store pages work.")).toBeTruthy();
  expect(mockedImport).not.toHaveBeenCalled();
});

test('a found product shows its photo, name, brand and price; Add to closet queues it prefilled and returns to the closet', async () => {
  await render(<AddLinkScreen />);
  await findLink(`  ${LINK}  `);

  expect(await screen.findByText('Camisa Brisa')).toBeTruthy();
  expect(mockedImport).toHaveBeenCalledWith({ url: LINK, date: '2026-12-12' });
  expect(saveLinkPhoto).toHaveBeenCalledWith(IMAGE);
  expect(screen.getByText('Acme')).toBeTruthy();
  expect(screen.getByText(formatMoney(129900, 'COP', 'en'))).toBeTruthy();
  expect(screen.getByLabelText('Camisa Brisa')).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Add to closet' }));

  expect(mockEnqueue).toHaveBeenCalledWith([PHOTO], { price: 129900, currency: 'COP', brand: 'Acme', notes: 'Camisa Brisa · Navy' });
  expect(deleteLinkPhoto).toHaveBeenCalledWith(PHOTO);
  expect(router.navigate).toHaveBeenCalledWith('/closet');
});

test('a product without a name says so instead', async () => {
  const unnamed = { ...PRODUCT };
  delete unnamed.name;
  mockedImport.mockResolvedValue({ ok: true, result: { ...FOUND, product: unnamed } as ImportLinkResponse });
  await render(<AddLinkScreen />);
  await findLink(LINK);

  expect(await screen.findByText('No name on the page')).toBeTruthy();
});

test('Another link clears the result and deletes its photo', async () => {
  await render(<AddLinkScreen />);
  await findLink(LINK);
  await fireEvent.press(await screen.findByRole('button', { name: 'Another link' }));

  expect(deleteLinkPhoto).toHaveBeenCalledWith(PHOTO);
  expect(screen.getByLabelText('Product link').props.value).toBe('');
  expect(screen.getByRole('button', { name: 'Find it' })).toBeTruthy();
});

test('leaving while the page is being read never writes its photo', async () => {
  let answer: (value: Awaited<ReturnType<typeof importLink>>) => void = () => undefined;
  mockedImport.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { unmount } = await render(<AddLinkScreen />);
  await findLink(LINK);
  await screen.findByText('Reading the page…');

  await unmount();
  await act(async () => {
    answer({ ok: true, result: FOUND });
    await Promise.resolve();
  });

  expect(saveLinkPhoto).not.toHaveBeenCalled();
});

test('leaving while the photo is being written deletes it once written', async () => {
  let written: (uri: string) => void = () => undefined;
  jest.mocked(saveLinkPhoto).mockReturnValue(new Promise((resolve) => (written = resolve)));
  const { unmount } = await render(<AddLinkScreen />);
  await findLink(LINK);
  await waitFor(() => {
    expect(saveLinkPhoto).toHaveBeenCalledTimes(1);
  });

  await unmount();
  await act(async () => {
    written(PHOTO);
    await Promise.resolve();
  });

  expect(deleteLinkPhoto).toHaveBeenCalledWith(PHOTO);
});

test('a double tap on Add to closet queues the garment once', async () => {
  await render(<AddLinkScreen />);
  await findLink(LINK);
  const add = await screen.findByRole('button', { name: 'Add to closet' });

  await fireEvent.press(add);
  await fireEvent.press(add);

  expect(mockEnqueue).toHaveBeenCalledTimes(1);
});

test('leaving the screen deletes the photo it saved', async () => {
  const { unmount } = await render(<AddLinkScreen />);
  await findLink(LINK);
  await screen.findByText('Camisa Brisa');

  await unmount();

  expect(deleteLinkPhoto).toHaveBeenCalledWith(PHOTO);
});

test.each([
  ['blocked', "That link can't be opened. Only public store pages work."],
  ['unreachable', "Couldn't reach that page. The store may not allow it."],
  ['timeout', 'The page took too long to answer.'],
  ['not_a_page', "That link isn't a product page."],
  ['too_large', 'That page is too large to read.'],
  ['no_product', "Couldn't find a product on that page."],
  ['no_image', 'Found the product, but not its photo.'],
] as const)('%s says so and offers a screenshot instead', async (reason, message) => {
  mockedImport.mockResolvedValue({ ok: true, result: { kind: 'failed', reason, product: null } });
  await render(<AddLinkScreen />);
  await findLink(LINK);

  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Use a screenshot instead' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});

test('Use a screenshot instead picks one photo to crop and queues it with what the page did say', async () => {
  const gorra: LinkProduct = { sourceUrl: LINK, name: 'Gorra', price: 20, currency: 'USD' };
  mockedImport.mockResolvedValue({ ok: true, result: { kind: 'failed', reason: 'no_image', product: gorra } });
  await render(<AddLinkScreen />);
  await findLink(LINK);

  expect(await screen.findByText('Your screenshot keeps the price and brand found.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Use a screenshot instead' }));

  await waitFor(() => {
    expect(mockEnqueue).toHaveBeenCalledWith([PICKED], { price: 20, currency: 'USD', brand: null, notes: 'Gorra' });
  });
  expect(mockedLibrary).toHaveBeenCalledWith({ mediaTypes: ['images'], allowsEditing: true, quality: 1 });
  expect(router.navigate).toHaveBeenCalledWith('/closet');
});

test('a canceled screenshot stays on the screen', async () => {
  mockedImport.mockResolvedValue({ ok: true, result: { kind: 'failed', reason: 'timeout', product: null } });
  mockedLibrary.mockResolvedValue({ canceled: true, assets: null });
  await render(<AddLinkScreen />);
  await findLink(LINK);
  await fireEvent.press(await screen.findByRole('button', { name: 'Use a screenshot instead' }));

  await waitFor(() => {
    expect(mockedLibrary).toHaveBeenCalledTimes(1);
  });
  expect(mockEnqueue).not.toHaveBeenCalled();
  expect(router.navigate).not.toHaveBeenCalled();
});

test("over today's quota: says when it resets and offers no Try again", async () => {
  mockedImport.mockResolvedValue({ ok: false, error: 'over_quota' });
  await render(<AddLinkScreen />);
  await findLink(LINK);

  expect(await screen.findByText("You've used today's store links. They reset at midnight.")).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Use a screenshot instead' })).toBeTruthy();
});

test('offline: Try again sends the link again', async () => {
  mockedImport.mockResolvedValueOnce({ ok: false, error: 'network' });
  await render(<AddLinkScreen />);
  await findLink(LINK);
  await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('Camisa Brisa')).toBeTruthy();
  expect(mockedImport).toHaveBeenCalledTimes(2);
});

test('a photo that cannot be saved on the phone says so', async () => {
  jest.mocked(saveLinkPhoto).mockRejectedValue(new Error('disk full'));
  await render(<AddLinkScreen />);
  await findLink(LINK);

  expect(await screen.findByText("Couldn't save the photo. Try again.")).toBeTruthy();
});

test('opened from a share, it reads the link in the shared text at once', async () => {
  holdShare({ kind: 'text', text: 'Mira esto! https://shop.example/p/brisa.' });
  await render(<AddLinkScreen />);

  expect(await screen.findByText('Camisa Brisa')).toBeTruthy();
  expect(mockedImport).toHaveBeenCalledTimes(1);
  expect(mockedImport).toHaveBeenCalledWith({ url: LINK, date: '2026-12-12' });
});

test('a shared text fills the field with its link alone', async () => {
  holdShare({ kind: 'text', text: 'Mira esto! https://shop.example/p/brisa.' });
  mockedImport.mockResolvedValue({ ok: false, error: 'network' });
  await render(<AddLinkScreen />);

  await screen.findByText("Couldn't connect. Check your internet and try again.");
  expect(screen.getByLabelText('Product link').props.value).toBe(LINK);
});

test('a share without a link says so, and reads nothing', async () => {
  holdShare({ kind: 'text', text: 'hola, mira esta camisa' });
  await render(<AddLinkScreen />);

  expect(await screen.findByText('That share has no link in it.')).toBeTruthy();
  expect(mockedImport).not.toHaveBeenCalled();
});

test('a route param can never start a read: only a share the app took itself does', async () => {
  await render(<AddLinkScreen />);

  expect(mockedImport).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Product link').props.value).toBe('');
});

test('the quota line shows once 3 store links are left', async () => {
  jest.mocked(fetchQuotaStatus).mockResolvedValue(quotaStatus({ link_import: { used: 17, limit: 20, resetsAt: null } }));
  await render(<AddLinkScreen />);

  expect(await screen.findByText('3 of 20 left today')).toBeTruthy();
});
