// "Sell it": a drafted listing the user edits, shares and posts, and marking the piece sold. Rendered
// directly with the draft call, the garment write, the share sheet and the browser mocked.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Alert, Linking, Share, type AlertButton } from 'react-native';

import SellScreen from '../app/sell/[id]';
import { updateGarment, type Garment } from '../closet/garmentRepository';
import { forgetQuota } from '../quota/quotaStore';
import { draftListing } from '../resale/resaleClient';
import { garment } from '../test/garmentFixture';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quota/quotaClient', () => require('../test/quotaClientMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../auth/AuthProvider', () => require('../test/authMock'));
jest.mock('expo-router', () => ({
  router: { back: jest.fn() },
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ id: 'garment-1' }),
}));
const mockLocale = { languageTag: 'en-US', languageCode: 'en', regionCode: 'CO' as string | null };
jest.mock('expo-localization', () => ({ getLocales: () => [mockLocale] }));
jest.mock('../lib/supabase', () => ({ supabase: {} }));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-12-10' }));
jest.mock('../closet/garmentRepository', () => ({ updateGarment: jest.fn() }));
jest.mock('../resale/resaleClient', () => ({ draftListing: jest.fn() }));
const mockCloset: { garments: Garment[] } = { garments: [] };
const mockReplaceLocal = jest.fn<undefined, [Garment]>();
jest.mock('../closet/ClosetProvider', () => ({
  useCloset: () => ({ garments: mockCloset.garments, thumbUrls: new Map<string, string>(), status: 'ready', replaceLocal: mockReplaceLocal }),
}));

const JEANS = garment({ category: 'jeans', colors: ['navy'], brand: 'Acme', size: 'M', price: 49.99, currency: 'USD', extraction_status: 'done' });
const DRAFT = { kind: 'ok' as const, title: 'Navy straight jeans', lines: ['Classic straight jeans.', 'Easy to pair with sneakers.'] };

let share: jest.SpiedFunction<typeof Share.share>;
let openURL: jest.SpiedFunction<typeof Linking.openURL>;
let alert: jest.SpiedFunction<typeof Alert.alert>;
let announced: jest.SpiedFunction<typeof AccessibilityInfo.announceForAccessibility>;

beforeEach(() => {
  jest.clearAllMocks();
  forgetQuota();
  mockLocale.regionCode = 'CO';
  mockLocale.languageTag = 'en-US';
  announced = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  mockCloset.garments = [JEANS];
  jest.mocked(draftListing).mockResolvedValue({ ok: true, result: DRAFT });
  jest.mocked(updateGarment).mockResolvedValue({ ok: true });
  share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

const press = async (name: string): Promise<void> => {
  await fireEvent.press(screen.getByRole('button', { name }));
};
async function drafted(): Promise<void> {
  await render(<SellScreen />);
  await press('Write the listing');
  await screen.findByLabelText('Title');
}

test('says what is sent, and drafts nothing until asked', async () => {
  await render(<SellScreen />);
  expect(screen.getByText('Jeans · Navy')).toBeOnTheScreen();
  expect(
    screen.getByText(
      "Its category, colors, pattern, fabric, fit, seasons and formality (not its photo, brand, size, notes or price) go to Anthropic to write the text. The app and its server don't store it; Anthropic applies its own retention rules.",
    ),
  ).toBeOnTheScreen();
  expect(draftListing).not.toHaveBeenCalled();
});

test('says it in Spanish too, with Anthropic’s own retention', async () => {
  mockLocale.languageTag = 'es-CO';
  await render(<SellScreen />);
  expect(
    screen.getByText(
      'Su categoría, colores, estampado, tela, corte, temporadas y formalidad (no su foto, marca, talla, notas ni precio) se envían a Anthropic para escribir el texto. Ni la app ni su servidor lo guardan; Anthropic aplica sus propias reglas de conservación.',
    ),
  ).toBeOnTheScreen();
});

test('announces the draft, its failure, and a piece marked sold or not', async () => {
  jest.mocked(draftListing).mockResolvedValueOnce({ ok: false, error: 'unavailable' });
  await render(<SellScreen />);
  await press('Write the listing');
  expect(announced).toHaveBeenLastCalledWith("Couldn't write the listing right now. Try again in a moment.");
  await press('Try again');
  expect(announced).toHaveBeenLastCalledWith('Your listing is ready to edit.');
  const sell = async (): Promise<void> => {
    alert.mockClear();
    await press('Mark as sold');
    const buttons: AlertButton[] = alert.mock.calls[0]?.[2] ?? [];
    await act(async () => {
      buttons.find(({ text }) => text === 'Mark as sold')?.onPress?.();
      await Promise.resolve();
    });
  };
  jest.mocked(updateGarment).mockResolvedValueOnce({ ok: false, error: 'network' });
  await sell();
  expect(announced).toHaveBeenLastCalledWith("Couldn't save. Check your internet and try again.");
  await sell();
  expect(announced).toHaveBeenLastCalledWith('Marked as sold.');
});

test('tapped twice, it drafts once', async () => {
  await render(<SellScreen />);
  const button = screen.getByRole('button', { name: 'Write the listing' });
  await act(async () => {
    void fireEvent.press(button);
    void fireEvent.press(button);
    await Promise.resolve();
  });
  expect(draftListing).toHaveBeenCalledTimes(1);
  expect(draftListing).toHaveBeenCalledWith({ garmentId: 'garment-1', date: '2026-12-10', language: 'en' });
});

test('shares the text as edited, without the suggested price', async () => {
  await drafted();
  expect(screen.getByText('Suggested price: $15.00 – $25.00 (30–50% of what you paid)')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Acme jeans, like new');
  await fireEvent.changeText(screen.getByLabelText('Description'), 'Worn twice.');
  await press('Share or copy');
  expect(share).toHaveBeenCalledWith({ message: 'Acme jeans, like new\n\nWorn twice.' });
});

test('a piece with no price says why none is suggested', async () => {
  mockCloset.garments = [{ ...JEANS, price: null, currency: null }];
  await drafted();
  expect(screen.getByText("No purchase price saved, so there's no price to suggest.")).toBeOnTheScreen();
});

test('opens the country’s selling sites in the browser', async () => {
  await drafted();
  await press('GoTrendier');
  expect(openURL).toHaveBeenLastCalledWith('https://www.gotrendier.com.co/');
  await press('Mercado Libre');
  expect(openURL).toHaveBeenLastCalledWith('https://www.mercadolibre.com.co/vender');
});

test('a country with no known site offers only sharing', async () => {
  mockLocale.regionCode = 'JP';
  await drafted();
  expect(screen.queryByText('Sell it on')).toBeNull();
  expect(screen.getByRole('button', { name: 'Share or copy' })).toBeOnTheScreen();
});

test('a failed draft can be retried, but not over the daily limit', async () => {
  jest.mocked(draftListing).mockResolvedValueOnce({ ok: false, error: 'unavailable' });
  await render(<SellScreen />);
  await press('Write the listing');
  expect(await screen.findByText("Couldn't write the listing right now. Try again in a moment.")).toBeOnTheScreen();
  jest.mocked(draftListing).mockResolvedValueOnce({ ok: false, error: 'over_quota' });
  await press('Try again');
  expect(await screen.findByText("You've used today's listings. They reset at midnight.")).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

describe('Mark as sold', () => {
  async function confirmSold(): Promise<void> {
    await press('Mark as sold');
    const buttons: AlertButton[] = alert.mock.calls[0]?.[2] ?? [];
    await act(async () => {
      buttons.find(({ text }) => text === 'Mark as sold')?.onPress?.();
      await Promise.resolve();
    });
  }

  test('asks first, then takes the piece out of the closet as a sold one', async () => {
    await render(<SellScreen />);
    await press('Mark as sold');
    expect(updateGarment).not.toHaveBeenCalled();
    alert.mockClear();
    const before = Date.now();
    await confirmSold();
    expect(updateGarment).toHaveBeenCalledWith('garment-1', { status: 'donated', sold: true });
    // With the day it left, which the recap reads before the server's row arrives.
    const row = mockReplaceLocal.mock.calls[0]?.[0] as Garment;
    expect(row).toEqual({ ...JEANS, status: 'donated', sold: true, updated_at: row.updated_at, left_at: row.updated_at });
    expect(Date.parse(row.updated_at)).toBeGreaterThanOrEqual(before);
  });

  test('a write that failed keeps the piece and says so', async () => {
    jest.mocked(updateGarment).mockResolvedValue({ ok: false, error: 'network' });
    await render(<SellScreen />);
    await confirmSold();
    expect(mockReplaceLocal).not.toHaveBeenCalled();
    expect(screen.getByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
  });

  test('a piece already sold offers nothing more', async () => {
    mockCloset.garments = [{ ...JEANS, status: 'donated', sold: true }];
    await render(<SellScreen />);
    expect(screen.getByText('Marked as sold.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Mark as sold' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Write the listing' })).toBeNull();
  });
});

test('a piece no longer in the closet says so', async () => {
  mockCloset.garments = [];
  await render(<SellScreen />);
  expect(screen.getByText("This piece isn't in your closet anymore.")).toBeOnTheScreen();
});
