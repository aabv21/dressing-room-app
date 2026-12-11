// The "How does it look?" result screen (mockup 01 screen 3): the score ring, label, AI confidence,
// reasons, a one-tap swap, and Save / I'll wear it. Rendered directly with the closet, the AI
// client and the outfit repository mocked.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { randomUUID } from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import * as Speech from 'expo-speech';
import { captureRef } from 'react-native-view-shot';

import RateScreen from '../app/rate';
import { I18nProvider } from '../i18n/I18nProvider';
import { kvRemove, kvSet } from '../lib/kv';
import { storedForYouKey, storeForYou } from '../outfits/storedForYou';
import type { ForYouCard } from '../outfits/types';
import { dequeueWear, queuedWears, wearQueueKey } from '../outfits/wearQueue';
import type { Garment } from '../closet/garmentRepository';
import { rateOutfit, type AiOutcome } from '../outfits/aiClient';
import { logWear, saveOutfit, updateSavedOutfit } from '../outfits/outfitRepository';
import type { RatingResult } from '../outfits/types';
import { garment } from '../test/garmentFixture';
import { fetchQuotaStatus } from '../quota/quotaClient';
import { forgetQuota } from '../quota/quotaStore';
import { quotaStatus } from '../test/quotaFixture';

// UUID-shaped, as the screen checks before calling the function.
const TOP = '00000000-0000-4000-8000-000000000001';
const SKIRT = '00000000-0000-4000-8000-000000000002';
const HEELS = '00000000-0000-4000-8000-000000000003';
const BOOTS = '00000000-0000-4000-8000-000000000004';
const SAVED = '00000000-0000-4000-8000-0000000000aa';

const mockParams: { ids?: string; occasion?: string; saved?: string } = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quota/quotaClient', () => require('../test/quotaClientMock'));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
}));

jest.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ userId: 'user-1' }),
}));

const mockCloset: { garments: Garment[] } = { garments: [] };
const mockRefresh = jest.fn(() => Promise.resolve());
jest.mock('../closet/ClosetProvider', () => ({
  useCloset: () => ({
    garments: mockCloset.garments,
    thumbUrls: new Map([[TOP, `https://signed/${TOP}`]]),
    status: 'ready',
    refresh: mockRefresh,
    replaceLocal: jest.fn(),
    removeLocal: jest.fn(),
  }),
}));

jest.mock('../outfits/aiClient', () => ({
  rateOutfit: jest.fn(),
}));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-11-08' }));

jest.mock('../outfits/outfitRepository', () => ({
  logWear: jest.fn(),
  saveOutfit: jest.fn(),
  updateSavedOutfit: jest.fn(),
}));

jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(() => Promise.resolve(true)), shareAsync: jest.fn() }));
// Reduce Motion on, so the ring shows its score at once; ScoreRing.test covers the count-up.
jest.mock('react-native-reanimated', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock()'s factory can only reference globals (incl. `require`), not a module-scoped import
  ...(require('../test/reanimatedMock') as Record<string, unknown>),
  useReducedMotion: () => true,
}));
jest.mock('../stats/wearsRepository', () => ({ deleteWear: jest.fn(() => Promise.resolve({ ok: true })) }));

const mockedRate = jest.mocked(rateOutfit);
const mockedLogWear = jest.mocked(logWear);
const mockedSaveOutfit = jest.mocked(saveOutfit);
const mockedUpdateSaved = jest.mocked(updateSavedOutfit);
const mockedUuid = jest.mocked(randomUUID);
const mockedCanGoBack = jest.mocked(router.canGoBack);

const CLOSET: Garment[] = [
  garment({ id: TOP, category: 'blouse', colors: ['black'], extraction_status: 'done', wear_count: 9 }),
  garment({ id: SKIRT, category: 'skirt', colors: ['camel'], extraction_status: 'done', wear_count: 1 }),
  garment({ id: HEELS, category: 'heels', colors: ['black'], extraction_status: 'done', wear_count: 0 }),
  garment({ id: BOOTS, category: 'boots', colors: ['brown'], extraction_status: 'done', wear_count: 4 }),
];

function result(overrides: Partial<RatingResult> = {}): RatingResult {
  return {
    score: 78,
    label: 'good',
    confidence: 85,
    estimated: false,
    reasons: [],
    weakestSlot: null,
    swap: null,
    noBetterSwap: false,
    ...overrides,
  };
}

function ok(value: RatingResult): Promise<AiOutcome<RatingResult>> {
  return Promise.resolve({ ok: true, result: value });
}

beforeEach(() => {
  forgetQuota();
  jest.mocked(fetchQuotaStatus).mockReset().mockReturnValue(new Promise(() => undefined));
  mockParams.ids = `${TOP},${SKIRT},${HEELS}`;
  mockParams.occasion = 'office';
  delete mockParams.saved;
  mockCloset.garments = CLOSET;
  mockedUpdateSaved.mockReset();
  mockedRate.mockReset();
  mockedLogWear.mockReset();
  mockedSaveOutfit.mockReset();
  mockedUuid.mockReset();
  mockedUuid.mockReturnValueOnce('wear-1').mockReturnValueOnce('wear-2');
  mockedCanGoBack.mockReturnValue(true);
  jest.mocked(router.back).mockClear();
  jest.mocked(router.replace).mockClear();
  jest.mocked(router.push).mockClear();
  jest.mocked(router.dismissTo).mockClear();
  mockRefresh.mockClear();
  kvRemove('outfit.worn.user-1');
  kvRemove(wearQueueKey('user-1'));
  kvRemove(storedForYouKey('user-1'));
});

/** Opens the save sheet from the anchored Save. */
async function openSaveSheet(): Promise<void> {
  await fireEvent.press(await screen.findByRole('button', { name: 'Save' }));
}

/** Opens the save sheet, types `name` when given, and presses `button` in it. */
async function saveFromSheet(button: 'Save' | 'Save changes' | 'Save as new', name?: string): Promise<void> {
  await openSaveSheet();
  const sheet = screen.getByTestId('save-choice');
  if (name !== undefined) await fireEvent.changeText(within(sheet).getByLabelText('Name (optional)'), name);
  await fireEvent.press(within(sheet).getByRole('button', { name: button }));
}

test('rates the outfit on mount and shows the score and label, with no confidence line when the AI is sure', async () => {
  mockedRate.mockReturnValue(ok(result()));
  await render(<RateScreen />);

  expect(await screen.findByText('78%')).toBeOnTheScreen();
  expect(screen.getByText('Looks good')).toBeOnTheScreen();
  expect(screen.queryByText(/AI confidence|isn't very sure|estimate/)).toBeNull();
  expect(screen.getByText('HOW DOES IT LOOK?')).toBeOnTheScreen();
  expect(screen.getByRole('header', { name: 'How does it look?' })).toBeOnTheScreen();
  expect(mockedRate).toHaveBeenCalledTimes(1);
  expect(mockedRate).toHaveBeenCalledWith({
    garmentIds: [TOP, SKIRT, HEELS],
    occasion: 'office',
    date: '2026-11-08',
  });
});

test('shows the loading ring and text while the rating is pending', async () => {
  mockedRate.mockReturnValue(new Promise(() => undefined));
  await render(<RateScreen />);

  expect(screen.getByText('Looking at your outfit…')).toBeOnTheScreen();
  expect(screen.getByTestId('score-ring-placeholder')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: "I'll wear it" })).toBeNull();
});

test('an unknown occasion param is sent as no occasion', async () => {
  mockParams.occasion = 'beach';
  mockedRate.mockReturnValue(ok(result()));
  await render(<RateScreen />);

  await screen.findByText('78%');
  expect(mockedRate).toHaveBeenCalledWith(expect.objectContaining({ occasion: null }));
});

test('an estimated rating says so in words', async () => {
  mockedRate.mockReturnValue(ok(result({ estimated: true, confidence: null })));
  await render(<RateScreen />);

  expect(await screen.findByText('This score is an estimate.')).toBeOnTheScreen();
  expect(screen.queryByText(/%$/, { includeHiddenElements: false })).toBeTruthy();
  expect(screen.queryByText(/AI confidence/)).toBeNull();
});

test.each([
  [59, true],
  [60, false],
] as const)('a confidence of %i shows the low-confidence line: %s', async (confidence, shown) => {
  mockedRate.mockReturnValue(ok(result({ confidence })));
  await render(<RateScreen />);
  await screen.findByText('78%');

  expect(screen.queryByText("The AI isn't very sure about this one.") !== null).toBe(shown);
});

test('the result arrives with a success haptic, once', async () => {
  const notify = jest.mocked(Haptics.notificationAsync);
  notify.mockClear();
  mockedRate.mockReturnValue(ok(result()));
  await render(<RateScreen />);
  await screen.findByText('78%');

  expect(notify).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Success);
});

test('renders good and warn reasons with their icons, localizing the colors', async () => {
  mockedRate.mockReturnValue(
    ok(
      result({
        reasons: [
          { key: 'rating.reason.color_harmony.good', tone: 'good', params: { colors: 'black,camel' } },
          { key: 'rating.reason.body_flattery.good', tone: 'good' },
          { key: 'rating.reason.formality_coherence.warn', tone: 'warn' },
        ],
      }),
    ),
  );
  await render(<RateScreen />);

  expect(await screen.findByText('Black and camel go well together')).toBeOnTheScreen();
  expect(screen.getByText('It flatters your body type (from your profile)')).toBeOnTheScreen();
  expect(screen.getByText('The pieces mix very different levels of formality')).toBeOnTheScreen();
  expect(screen.getAllByTestId('reason-icon-good')).toHaveLength(2);
  expect(screen.getAllByTestId('reason-icon-warn')).toHaveLength(1);
});

test('empty colors and an unknown reason key never render a broken row', async () => {
  mockedRate.mockReturnValue(
    ok(
      result({
        reasons: [
          { key: 'rating.reason.color_harmony.good', tone: 'good', params: { colors: '' } },
          { key: 'rating.reason.not_a_dimension.good', tone: 'good' },
        ],
      }),
    ),
  );
  await render(<RateScreen />);

  expect(await screen.findByText('The colors go well together')).toBeOnTheScreen();
  expect(screen.getAllByTestId('reason-icon-good')).toHaveLength(1);
  expect(screen.queryByText(/rating\.reason/)).toBeNull();
});

test('three colors are joined for the locale', async () => {
  mockedRate.mockReturnValue(
    ok(
      result({
        reasons: [{ key: 'rating.reason.color_harmony.good', tone: 'good', params: { colors: 'navy,white,light_blue' } }],
      }),
    ),
  );
  await render(<RateScreen />);

  expect(await screen.findByText('Navy, white and light blue go well together')).toBeOnTheScreen();
});

test("a swap whose target isn't in the local closet refreshes the closet once and then shows the card", async () => {
  mockCloset.garments = CLOSET.filter((g) => g.id !== BOOTS);
  mockedRate.mockReturnValue(
    ok(result({ score: 62, label: 'fair', weakestSlot: 'shoes', swap: { fromId: HEELS, toId: BOOTS, score: 81 } })),
  );
  const view = await render(<RateScreen />);
  await screen.findByText('62%');

  expect(mockRefresh).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: 'Try the swap' })).toBeNull();

  // The refresh brings the garment in: the card shows, and nothing is refreshed again.
  mockCloset.garments = CLOSET;
  await view.rerender(<RateScreen />);
  expect(await screen.findByRole('button', { name: 'Try the swap' })).toBeOnTheScreen();
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

test('a swap to a garment taken out of suggestions (a cached rating) is hidden', async () => {
  mockCloset.garments = CLOSET.map((g) => (g.id === BOOTS ? { ...g, suggest: false } : g));
  mockedRate.mockReturnValue(
    ok(result({ score: 62, label: 'fair', weakestSlot: 'shoes', swap: { fromId: HEELS, toId: BOOTS, score: 81 } })),
  );
  await render(<RateScreen />);
  await screen.findByText('62%');

  expect(screen.queryByRole('button', { name: 'Try the swap' })).toBeNull();
  expect(mockRefresh).not.toHaveBeenCalled();
});

test('"Try the swap" re-rates the outfit with the swapped id on the same screen', async () => {
  mockedRate
    .mockReturnValueOnce(
      ok(result({ score: 62, label: 'fair', weakestSlot: 'shoes', swap: { fromId: HEELS, toId: BOOTS, score: 81 } })),
    )
    .mockReturnValueOnce(ok(result({ score: 81, label: 'good' })));
  await render(<RateScreen />);

  expect(await screen.findByText('Try: swap Heels · Black for Boots · Brown')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Try the swap' }));

  expect(await screen.findByText('81%')).toBeOnTheScreen();
  expect(mockedRate).toHaveBeenCalledTimes(2);
  expect(mockedRate).toHaveBeenLastCalledWith({
    garmentIds: [TOP, SKIRT, BOOTS],
    occasion: 'office',
    date: '2026-11-08',
  });
  expect(screen.queryByText(/Try: swap/)).toBeNull();
});

test('a swap whose target is gone on re-rating shows the not-found message, not a crash', async () => {
  mockedRate
    .mockReturnValueOnce(
      ok(result({ score: 62, label: 'fair', weakestSlot: 'shoes', swap: { fromId: HEELS, toId: BOOTS, score: 81 } })),
    )
    .mockReturnValueOnce(Promise.resolve({ ok: false, error: 'not_found' }));
  await render(<RateScreen />);

  await fireEvent.press(await screen.findByRole('button', { name: 'Try the swap' }));

  expect(await screen.findByText('Some of these pieces are no longer in your closet.')).toBeOnTheScreen();
});

test('noBetterSwap shows its line', async () => {
  mockedRate.mockReturnValue(ok(result({ score: 64, label: 'fair', weakestSlot: 'shoes', noBetterSwap: true })));
  await render(<RateScreen />);

  expect(await screen.findByText('It already works, no better swap')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Try the swap' })).toBeNull();
});

test('a low fallback result without a swap search shows neither the swap nor the no-better line', async () => {
  mockedRate.mockReturnValue(
    ok(result({ score: 55, label: 'fair', estimated: true, confidence: null, weakestSlot: 'shoes', swap: null, noBetterSwap: false })),
  );
  await render(<RateScreen />);

  expect(await screen.findByText('55%')).toBeOnTheScreen();
  expect(screen.queryByText('It already works, no better swap')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Try the swap' })).toBeNull();
});

describe('the "Missing something?" link', () => {
  const LINK = 'Missing something? → For you';

  test.each([
    ['no better swap', result({ score: 64, label: 'fair', weakestSlot: 'shoes', noBetterSwap: true })],
    [
      'a fallback result with no swap search',
      result({ score: 55, label: 'fair', estimated: true, confidence: null, weakestSlot: 'shoes', swap: null }),
    ],
  ])('shows under 70 with %s, and opens For you', async (_name, value) => {
    mockedRate.mockReturnValue(ok(value));
    await render(<RateScreen />);

    await fireEvent.press(await screen.findByRole('link', { name: LINK }));

    expect(router.push).toHaveBeenCalledWith('/for-you');
  });

  test.each([
    ['a swap is offered', result({ score: 64, label: 'fair', weakestSlot: 'shoes', swap: { fromId: HEELS, toId: BOOTS, score: 81 } })],
    ['the score is 70', result({ score: 70, label: 'good', noBetterSwap: true })],
    ['the score is high', result()],
  ])('is hidden when %s', async (_name, value) => {
    mockedRate.mockReturnValue(ok(value));
    await render(<RateScreen />);

    await screen.findByText(`${String(value.score)}%`);
    expect(screen.queryByRole('link', { name: LINK })).toBeNull();
  });

  const BOOTS_IDEA: ForYouCard = {
    id: 'boots-camel',
    category: 'boots',
    colors: ['camel'],
    newOutfits: 6,
    combinesWith: 4,
    line: null,
    lineKey: 'forYou.line.top',
    lineParams: {},
    searchQuery: 'camel boots',
  };
  const LOW_SHOES = result({ score: 64, label: 'fair', weakestSlot: 'shoes', noBetterSwap: true });

  test('with a stored idea for the weakest slot, the link names it', async () => {
    storeForYou('user-1', 'en', { kind: 'ok', ideas: [{ ...BOOTS_IDEA, id: 'bag', category: 'bag' }, BOOTS_IDEA] });
    mockedRate.mockReturnValue(ok(LOW_SHOES));
    await render(<RateScreen />);

    expect(await screen.findByRole('link', { name: 'Missing something? Try: Boots · Camel → For you' })).toBeOnTheScreen();
  });

  test("a stored idea the closet now owns isn't named: the generic copy shows", async () => {
    storeForYou('user-1', 'en', { kind: 'ok', ideas: [BOOTS_IDEA] });
    mockCloset.garments = [
      ...CLOSET,
      garment({ id: 'bought-boots', category: 'boots', colors: ['camel', 'black'], extraction_status: 'done' }),
    ];
    mockedRate.mockReturnValue(ok(LOW_SHOES));
    await render(<RateScreen />);

    expect(await screen.findByRole('link', { name: LINK })).toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: 'Missing something? Try: Boots · Camel → For you' })).toBeNull();
  });

  test('without one, the generic copy shows', async () => {
    storeForYou('user-1', 'en', { kind: 'ok', ideas: [{ ...BOOTS_IDEA, id: 'bag', category: 'bag' }] });
    mockedRate.mockReturnValue(ok(LOW_SHOES));
    await render(<RateScreen />);

    expect(await screen.findByRole('link', { name: LINK })).toBeOnTheScreen();
  });

  test("the named suggestion uses only the current language's stored ideas", async () => {
    storeForYou('user-1', 'es', { kind: 'ok', ideas: [BOOTS_IDEA] });
    mockedRate.mockReturnValue(ok(LOW_SHOES));
    await render(<RateScreen />);

    expect(await screen.findByRole('link', { name: LINK })).toBeOnTheScreen();
  });

  test('names it in Spanish too', async () => {
    storeForYou('user-1', 'es', { kind: 'ok', ideas: [BOOTS_IDEA] });
    mockedRate.mockReturnValue(ok(LOW_SHOES));
    kvSet('locale-preference', 'es');
    try {
      await render(
        <I18nProvider>
          <RateScreen />
        </I18nProvider>,
      );
      expect(await screen.findByRole('link', { name: '¿Te falta algo? Prueba con: Botas · Camel → Para ti' })).toBeOnTheScreen();
    } finally {
      kvSet('locale-preference', 'system');
    }
  });

  test('reads "¿Te falta algo? → Para ti" in Spanish', async () => {
    mockedRate.mockReturnValue(ok(result({ score: 64, label: 'fair', noBetterSwap: true })));
    kvSet('locale-preference', 'es');
    try {
      await render(
        <I18nProvider>
          <RateScreen />
        </I18nProvider>,
      );
      expect(await screen.findByRole('link', { name: '¿Te falta algo? → Para ti' })).toBeOnTheScreen();
    } finally {
      kvSet('locale-preference', 'system');
    }
  });
});

test('renders the outfit pieces in slot order with their wear counts', async () => {
  mockedRate.mockReturnValue(ok(result()));
  await render(<RateScreen />);

  await screen.findByText('78%');
  const labels = screen.getAllByTestId(/^outfit-piece-/).map((row) => row.props.testID as string);
  expect(labels).toEqual([`outfit-piece-${TOP}`, `outfit-piece-${SKIRT}`, `outfit-piece-${HEELS}`]);
  expect(screen.getByText('Blouse · Black')).toBeOnTheScreen();
  expect(screen.getByText('9 wears')).toBeOnTheScreen();
  expect(screen.getByText('never worn')).toBeOnTheScreen();
});

test('Save calls saveOutfit with the ids once, then shows Saved ✓', async () => {
  mockedRate.mockReturnValue(ok(result()));
  let resolveSave: (value: { ok: true }) => void = () => undefined;
  mockedSaveOutfit.mockReturnValue(
    new Promise((resolve) => {
      resolveSave = resolve;
    }),
  );
  await render(<RateScreen />);

  await openSaveSheet();
  const save = within(screen.getByTestId('save-choice')).getByRole('button', { name: 'Save' });
  await fireEvent.press(save);
  await fireEvent.press(save);
  expect(mockedSaveOutfit).toHaveBeenCalledTimes(1);
  expect(mockedSaveOutfit).toHaveBeenCalledWith([TOP, SKIRT, HEELS], 78, { name: null, occasion: 'office' });
  expect(screen.getByRole('button', { name: "I'll wear it" })).toBeDisabled();

  resolveSave({ ok: true });
  expect(await screen.findByRole('button', { name: 'Saved ✓' })).toBeDisabled();
  expect(screen.getByRole('button', { name: "I'll wear it" })).toBeEnabled();
});

test('after Save, the confirmation links to the Closet’s Saved segment', async () => {
  mockedRate.mockReturnValue(ok(result()));
  mockedSaveOutfit.mockResolvedValue({ ok: true });
  await render(<RateScreen />);

  await saveFromSheet('Save');
  await fireEvent.press(await screen.findByRole('link', { name: 'See it in Saved' }));

  expect(router.dismissTo).toHaveBeenCalledWith({ pathname: '/closet', params: { segment: 'saved' } });
});

test('a failed save shows the error in the CTA notice and can be tried again', async () => {
  mockedRate.mockReturnValue(ok(result()));
  mockedSaveOutfit.mockResolvedValueOnce({ ok: false, error: 'network' }).mockResolvedValueOnce({ ok: true });
  await render(<RateScreen />);

  await saveFromSheet('Save');
  expect(await screen.findByText("Couldn't connect. Check your internet and try again.")).toBeOnTheScreen();

  await saveFromSheet('Save');
  expect(await screen.findByRole('button', { name: 'Saved ✓' })).toBeOnTheScreen();
  expect(screen.queryByText("Couldn't connect. Check your internet and try again.")).toBeNull();
});

test('"I\'ll wear it" logs the wear with the score, then shows Logged ✓ and refreshes the closet', async () => {
  mockedRate.mockReturnValue(ok(result()));
  mockedLogWear.mockResolvedValue({ ok: true });
  await render(<RateScreen />);

  const wear = await screen.findByRole('button', { name: "I'll wear it" });
  await fireEvent.press(wear);
  await fireEvent.press(wear);

  expect(await screen.findByRole('button', { name: 'Logged ✓' })).toBeDisabled();
  expect(mockedLogWear).toHaveBeenCalledTimes(1);
  expect(mockedLogWear).toHaveBeenCalledWith({
    wearId: 'wear-1',
    garmentIds: [TOP, SKIRT, HEELS],
    wornOn: '2026-11-08',
    occasion: 'office',
    score: 78,
  });
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

test('rating the same outfit again (Build: rate, wear, back, rate) opens as Logged ✓, in any id order', async () => {
  mockedRate.mockReturnValue(ok(result()));
  mockedLogWear.mockResolvedValue({ ok: true });
  const first = await render(<RateScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: "I'll wear it" }));
  await screen.findByRole('button', { name: 'Logged ✓' });
  await first.unmount();

  mockParams.ids = `${HEELS},${TOP},${SKIRT}`;
  await render(<RateScreen />);
  await screen.findByText('78%');

  expect(screen.getByRole('button', { name: 'Logged ✓' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: "I'll wear it" })).toBeNull();
  expect(mockedLogWear).toHaveBeenCalledTimes(1);
});

test('retrying a failed wear reuses the same wear id', async () => {
  mockedRate.mockReturnValue(ok(result()));
  mockedLogWear.mockResolvedValueOnce({ ok: false, error: 'unknown' }).mockResolvedValueOnce({ ok: true });
  await render(<RateScreen />);

  await fireEvent.press(await screen.findByRole('button', { name: "I'll wear it" }));
  expect(await screen.findByText('Something went wrong. Try again.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: "I'll wear it" }));

  expect(await screen.findByRole('button', { name: 'Logged ✓' })).toBeOnTheScreen();
  expect(mockedLogWear.mock.calls.map(([input]) => input.wearId)).toEqual(['wear-1', 'wear-1']);
});

test('offline, I\'ll wear it is queued and shows Logged with the note', async () => {
  mockedRate.mockReturnValue(ok(result()));
  mockedLogWear.mockResolvedValueOnce({ ok: false, error: 'network' });
  await render(<RateScreen />);

  await fireEvent.press(await screen.findByRole('button', { name: "I'll wear it" }));

  expect(await screen.findByRole('button', { name: 'Logged ✓' })).toBeOnTheScreen();
  expect(screen.getByText("Logged — it syncs when you're back online.")).toBeOnTheScreen();
  expect(queuedWears('user-1').map((w) => w.wearId)).toEqual(['wear-1']);

  // Sent by the flusher: the note goes on the next render.
  dequeueWear('user-1', 'wear-1');
  await screen.rerender(<RateScreen />);
  expect(screen.queryByText("Logged — it syncs when you're back online.")).toBeNull();
});

test('a 429 says when the quota renews and offers Build instead of a retry', async () => {
  mockedRate.mockResolvedValue({ ok: false, error: 'over_quota' });
  await render(<RateScreen />);

  expect(await screen.findByText("You've used today's AI ratings. They reset at midnight.")).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Build your own' }));
  // Back down to the tabs, on Build, instead of stacking a second tab navigator over the rating.
  expect(router.dismissTo).toHaveBeenCalledWith('/build');
});

test('a long rating says so in stages', async () => {
  jest.useFakeTimers();
  try {
    mockedRate.mockReturnValue(new Promise(() => undefined));
    await render(<RateScreen />);

    expect(screen.getByText('Looking at your outfit…')).toBeOnTheScreen();
    await act(async () => {
      jest.advanceTimersByTime(6000);
      await Promise.resolve();
    });
    expect(screen.getByText('Still thinking…')).toBeOnTheScreen();
    await act(async () => {
      jest.advanceTimersByTime(14000);
      await Promise.resolve();
    });
    expect(screen.getByText('Almost there…')).toBeOnTheScreen();
  } finally {
    jest.useRealTimers();
  }
});

test.each(['network', 'unavailable'] as const)('a %s error shows a retry that rates again', async (error) => {
  mockedRate.mockResolvedValueOnce({ ok: false, error }).mockReturnValueOnce(ok(result()));
  await render(<RateScreen />);

  await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('78%')).toBeOnTheScreen();
  expect(mockedRate).toHaveBeenCalledTimes(2);
});

test.each([
  ['not_found', 'Some of these pieces are no longer in your closet.'],
  ['incomplete', 'This outfit is missing a piece: it needs a top and a bottom (or a one-piece) and shoes.'],
] as const)('%s shows its message and a back button that falls back to Build', async (error, message) => {
  mockedRate.mockResolvedValue({ ok: false, error });
  mockedCanGoBack.mockReturnValue(false);
  await render(<RateScreen />);

  expect(await screen.findByText(message)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Go back' }));
  expect(router.replace).toHaveBeenCalledWith('/build');
  expect(router.back).not.toHaveBeenCalled();
});

test('the header back button goes back when there is history', async () => {
  mockedRate.mockReturnValue(ok(result()));
  await render(<RateScreen />);

  await fireEvent.press(await screen.findByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalledTimes(1);
});

test('fewer than two ids is incomplete without calling the AI', async () => {
  mockParams.ids = TOP;
  await render(<RateScreen />);

  expect(
    await screen.findByText('This outfit is missing a piece: it needs a top and a bottom (or a one-piece) and shoes.'),
  ).toBeOnTheScreen();
  expect(mockedRate).not.toHaveBeenCalled();
});

test('ScoreRing exposes its score as a progressbar', async () => {
  mockedRate.mockReturnValue(ok(result()));
  await render(<RateScreen />);

  const ring = await screen.findByRole('progressbar');
  expect(ring).toHaveAccessibleName('Score');
  expect(ring).toHaveProp('accessibilityValue', { min: 0, max: 100, now: 78 });
});


test('new params on the open screen rate the new outfit from scratch', async () => {
  mockedRate.mockReturnValueOnce(ok(result())).mockReturnValueOnce(ok(result({ score: 90, label: 'great' })));
  await render(<RateScreen />);
  await screen.findByText('78%');

  mockParams.ids = `${TOP},${SKIRT},${BOOTS}`;
  await screen.rerender(<RateScreen />);

  expect(await screen.findByText('90%')).toBeOnTheScreen();
  expect(mockedRate).toHaveBeenLastCalledWith(expect.objectContaining({ garmentIds: [TOP, SKIRT, BOOTS] }));
});

test.each([
  ['en', 'The black tones work together'],
  ['es', 'Los tonos de negro combinan'],
] as const)('a single color reads as one tone (%s)', async (locale, text) => {
  mockedRate.mockReturnValue(
    ok(result({ reasons: [{ key: 'rating.reason.color_harmony.good', tone: 'good', params: { colors: 'black' } }] })),
  );
  kvSet('locale-preference', locale);
  try {
    await render(
      <I18nProvider>
        <RateScreen />
      </I18nProvider>,
    );
    expect(await screen.findByText(text)).toBeOnTheScreen();
  } finally {
    kvSet('locale-preference', 'system');
  }
});

test.each([
  ['a malformed id', `${TOP},not-a-uuid,${HEELS}`, 'Some of these pieces are no longer in your closet.'],
  [
    'more pieces than the function rates',
    Array.from({ length: 7 }, (_, index) => `00000000-0000-4000-8000-00000000010${String(index)}`).join(','),
    'This outfit is missing a piece: it needs a top and a bottom (or a one-piece) and shoes.',
  ],
])('%s is refused without calling the AI, with only a way back', async (_case, ids, message) => {
  mockParams.ids = ids;
  await render(<RateScreen />);

  expect(await screen.findByText(message)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Go back' })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(mockedRate).not.toHaveBeenCalled();
});

const LOW_WITH_SWAP = result({
  score: 62,
  label: 'fair',
  weakestSlot: 'shoes',
  swap: { fromId: HEELS, toId: BOOTS, score: 81 },
});

test('"Try the swap" is disabled once the outfit is logged', async () => {
  mockedRate.mockReturnValue(ok(LOW_WITH_SWAP));
  mockedLogWear.mockResolvedValue({ ok: true });
  await render(<RateScreen />);

  expect(await screen.findByRole('button', { name: 'Try the swap' })).toBeEnabled();
  await fireEvent.press(screen.getByRole('button', { name: "I'll wear it" }));

  expect(await screen.findByRole('button', { name: 'Logged ✓' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try the swap' })).toBeDisabled();
});

test('after a swap, Save sends the swapped ids', async () => {
  mockedRate.mockReturnValueOnce(ok(LOW_WITH_SWAP)).mockReturnValueOnce(ok(result({ score: 81, label: 'good' })));
  mockedSaveOutfit.mockResolvedValue({ ok: true });
  await render(<RateScreen />);

  await fireEvent.press(await screen.findByRole('button', { name: 'Try the swap' }));
  await screen.findByText('81%');
  await saveFromSheet('Save');

  expect(await screen.findByRole('button', { name: 'Saved ✓' })).toBeOnTheScreen();
  expect(mockedSaveOutfit).toHaveBeenCalledWith([TOP, SKIRT, BOOTS], 81, { name: null, occasion: 'office' });
});

test('after a swap, "I\'ll wear it" sends the swapped ids, the new score and a new wear id', async () => {
  mockedRate.mockReturnValueOnce(ok(LOW_WITH_SWAP)).mockReturnValueOnce(ok(result({ score: 81, label: 'good' })));
  mockedLogWear.mockResolvedValueOnce({ ok: false, error: 'unknown' }).mockResolvedValueOnce({ ok: true });
  await render(<RateScreen />);

  // A failed attempt on the original outfit takes the first wear id.
  await fireEvent.press(await screen.findByRole('button', { name: "I'll wear it" }));
  await screen.findByText('Something went wrong. Try again.');

  await fireEvent.press(screen.getByRole('button', { name: 'Try the swap' }));
  await screen.findByText('81%');
  await fireEvent.press(screen.getByRole('button', { name: "I'll wear it" }));

  expect(await screen.findByRole('button', { name: 'Logged ✓' })).toBeOnTheScreen();
  expect(mockedLogWear).toHaveBeenLastCalledWith({
    wearId: 'wear-2',
    garmentIds: [TOP, SKIRT, BOOTS],
    wornOn: '2026-11-08',
    occasion: 'office',
    score: 81,
  });
  expect(mockedLogWear.mock.calls.map(([input]) => input.wearId)).toEqual(['wear-1', 'wear-2']);
});

test('the ring is named in Spanish too', async () => {
  mockedRate.mockReturnValue(ok(result()));
  kvSet('locale-preference', 'es');
  try {
    await render(
      <I18nProvider>
        <RateScreen />
      </I18nProvider>,
    );
    expect(await screen.findByRole('progressbar')).toHaveAccessibleName('Puntaje');
  } finally {
    kvSet('locale-preference', 'system');
  }
});

test('Undo shows after the wear and brings "I\'ll wear it" back, with the swap', async () => {
  mockedRate.mockReturnValue(ok(result()));
  mockedLogWear.mockResolvedValue({ ok: true });
  await render(<RateScreen />);

  await fireEvent.press(await screen.findByRole('button', { name: "I'll wear it" }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));

  expect(await screen.findByRole('button', { name: "I'll wear it" })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('a failed undo says so and keeps Undo for a retry', async () => {
  const { deleteWear } = jest.requireMock<{ deleteWear: jest.Mock }>('../stats/wearsRepository');
  deleteWear.mockResolvedValueOnce({ ok: false, error: 'network' });
  mockedRate.mockReturnValue(ok(result()));
  mockedLogWear.mockResolvedValue({ ok: true });
  await render(<RateScreen />);

  await fireEvent.press(await screen.findByRole('button', { name: "I'll wear it" }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));

  expect(await screen.findByText("Couldn't undo. You can delete it from your Diary.")).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Undo' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Logged ✓' })).toBeDisabled();
});

/** The card's one thumbnail (TOP's) has drawn, so "Share image" is enabled. */
async function thumbnailLoaded(): Promise<void> {
  await fireEvent(screen.getByTestId(`share-image-${TOP}`), 'load', {
    nativeEvent: { source: { url: '', width: 1, height: 1, mediaType: null } },
  });
}

describe('sharing the outfit as an image', () => {
  beforeEach(() => {
    jest.mocked(captureRef).mockClear();
    jest.mocked(Sharing.shareAsync).mockReset();
    jest.mocked(Sharing.shareAsync).mockResolvedValue(undefined);
  });

  test('Share opens the card with the pieces, the score and the footer, and shares the captured PNG', async () => {
    mockedRate.mockReturnValue(ok(result({ score: 82 })));
    await render(<RateScreen />);
    await screen.findByText('82%');

    await fireEvent.press(screen.getByRole('button', { name: 'Share' }));

    const card = screen.getByTestId('share-card');
    expect(within(card).getByText('82')).toBeOnTheScreen();
    expect(within(card).getByText('Dressing Room')).toBeOnTheScreen();
    expect(within(card).getAllByTestId(/^share-piece-/)).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Share image' })).toBeDisabled();

    await thumbnailLoaded();
    await fireEvent.press(screen.getByRole('button', { name: 'Share image' }));

    expect(captureRef).toHaveBeenCalledTimes(1);
    expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///cache/outfit.png', expect.objectContaining({ mimeType: 'image/png' }));
    expect(screen.queryByTestId('share-card')).not.toBeOnTheScreen();
  });

  test('a failed capture shows a message in the sheet instead of crashing', async () => {
    jest.mocked(captureRef).mockRejectedValueOnce(new Error('not laid out'));
    mockedRate.mockReturnValue(ok(result()));
    await render(<RateScreen />);
    await screen.findByText('78%');

    await fireEvent.press(screen.getByRole('button', { name: 'Share' }));
    await thumbnailLoaded();
    await fireEvent.press(screen.getByRole('button', { name: 'Share image' }));

    expect(await screen.findByText("Couldn't create the image. Try again.")).toBeOnTheScreen();
    expect(screen.getByTestId('share-card')).toBeOnTheScreen();
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });

  test('no Share while the rating is loading', async () => {
    mockedRate.mockReturnValue(new Promise(() => undefined));
    await render(<RateScreen />);

    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  });

  test('in Spanish', async () => {
    kvSet('locale-preference', 'es');
    mockedRate.mockReturnValue(ok(result()));
    try {
      await render(
        <I18nProvider>
          <RateScreen />
        </I18nProvider>,
      );
      await screen.findByText('78%');
      await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));

      expect(screen.getByRole('header', { name: 'Compartir este outfit' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Compartir imagen' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Cerrar' })).toBeOnTheScreen();
    } finally {
      kvSet('locale-preference', 'system');
    }
  });
});

describe('listening to the rating', () => {
  beforeEach(() => {
    jest.mocked(Speech.speak).mockClear();
    jest.mocked(Speech.stop).mockClear();
  });

  test('Listen reads the score with its label, then the reasons', async () => {
    mockedRate.mockReturnValue(
      ok(
        result({
          score: 82,
          reasons: [
            { key: 'rating.reason.body_flattery.good', tone: 'good' },
            { key: 'rating.reason.formality_coherence.warn', tone: 'warn' },
          ],
        }),
      ),
    );
    await render(<RateScreen />);
    await screen.findByText('82%');

    await fireEvent.press(screen.getByRole('button', { name: 'Listen' }));

    expect(Speech.speak).toHaveBeenCalledWith(
      'Score 82 out of 100: Looks good. It flatters your body type (from your profile). The pieces mix very different levels of formality.',
      expect.objectContaining({ language: 'en-US' }),
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
    expect(Speech.stop).toHaveBeenCalled();
  });

  test('no Listen while the rating loads', async () => {
    mockedRate.mockReturnValue(new Promise(() => undefined));
    await render(<RateScreen />);

    expect(screen.queryByRole('button', { name: 'Listen' })).not.toBeOnTheScreen();
  });

  test('leaving the rating stops it', async () => {
    mockedRate.mockReturnValue(ok(result({ score: 82 })));
    const view = await render(<RateScreen />);
    await screen.findByText('82%');
    await fireEvent.press(screen.getByRole('button', { name: 'Listen' }));

    await view.unmount();

    expect(Speech.stop).toHaveBeenCalled();
  });
});

describe('an outfit adjusted from a saved one', () => {
  beforeEach(() => {
    mockParams.saved = SAVED;
    mockedRate.mockReturnValue(ok(result()));
  });

  test('Save asks whether to save over it or as a new one; "Save changes" updates it', async () => {
    mockedUpdateSaved.mockResolvedValue({ ok: true });
    await render(<RateScreen />);

    await openSaveSheet();
    const sheet = screen.getByTestId('save-choice');
    expect(within(sheet).getByRole('header', { name: 'Save this outfit' })).toBeOnTheScreen();
    expect(within(sheet).getByText('Leave it empty to keep its current name.')).toBeOnTheScreen();
    await fireEvent.press(within(sheet).getByRole('button', { name: 'Save changes' }));

    expect(mockedUpdateSaved).toHaveBeenCalledWith(SAVED, [TOP, SKIRT, HEELS], 78, { name: null, occasion: 'office' });
    expect(mockedSaveOutfit).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Saved ✓' })).toBeDisabled();
  });

  test('"Save as new" keeps the saved one and saves another', async () => {
    mockedSaveOutfit.mockResolvedValue({ ok: true });
    await render(<RateScreen />);

    await saveFromSheet('Save as new', 'Brunch');

    expect(mockedSaveOutfit).toHaveBeenCalledWith([TOP, SKIRT, HEELS], 78, { name: 'Brunch', occasion: 'office' });
    expect(mockedUpdateSaved).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Saved ✓' })).toBeOnTheScreen();
  });

  test('a saved outfit gone meanwhile says to save it as new instead, and nothing else is saved', async () => {
    mockedUpdateSaved.mockResolvedValue({ ok: false, error: 'invalid' });
    await render(<RateScreen />);

    await saveFromSheet('Save changes');

    expect(await screen.findByText("Couldn't update the saved outfit. Save it as new instead.")).toBeOnTheScreen();
    expect(mockedSaveOutfit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  test('a malformed saved id is ignored: the sheet offers a plain Save', async () => {
    mockParams.saved = 'outfit-1';
    mockedSaveOutfit.mockResolvedValue({ ok: true });
    await render(<RateScreen />);

    await openSaveSheet();
    expect(within(screen.getByTestId('save-choice')).queryByRole('button', { name: 'Save changes' })).toBeNull();
    await fireEvent.press(within(screen.getByTestId('save-choice')).getByRole('button', { name: 'Save' }));

    expect(mockedSaveOutfit).toHaveBeenCalledWith([TOP, SKIRT, HEELS], 78, { name: null, occasion: 'office' });
  });
});

test('"Edit in Build" takes the rated pieces, the occasion and the saved outfit back to Build', async () => {
  mockParams.saved = SAVED;
  mockedRate.mockReturnValue(ok(result()));
  await render(<RateScreen />);

  await fireEvent.press(await screen.findByRole('button', { name: 'Edit in Build' }));

  expect(router.dismissTo).toHaveBeenCalledWith({
    pathname: '/build',
    params: { ids: `${TOP},${SKIRT},${HEELS}`, occasion: 'office', saved: SAVED, link: expect.any(String) as unknown },
  });
});

test('under the result, how many ratings are left once few are', async () => {
  jest.mocked(fetchQuotaStatus).mockResolvedValue(quotaStatus({ rating: { used: 48, limit: 50, resetsAt: null } }));
  mockedRate.mockReturnValue(ok(result()));
  await render(<RateScreen />);

  await screen.findByText('78%');
  expect(await screen.findByText('2 of 50 left today')).toBeOnTheScreen();
});

describe('naming a saved outfit', () => {
  test('a typed name is saved trimmed with the occasion, and the field stops at 40 characters', async () => {
    mockedRate.mockReturnValue(ok(result()));
    mockedSaveOutfit.mockResolvedValue({ ok: true });
    await render(<RateScreen />);

    await openSaveSheet();
    const field = within(screen.getByTestId('save-choice')).getByLabelText('Name (optional)');
    expect(field.props.maxLength).toBe(40);
    await fireEvent.changeText(field, '  Friday dinner  ');
    await fireEvent.press(within(screen.getByTestId('save-choice')).getByRole('button', { name: 'Save' }));

    expect(mockedSaveOutfit).toHaveBeenCalledWith([TOP, SKIRT, HEELS], 78, { name: 'Friday dinner', occasion: 'office' });
    expect(await screen.findByRole('button', { name: 'Saved ✓' })).toBeOnTheScreen();
  });

  test('Cancel closes the sheet and saves nothing', async () => {
    mockedRate.mockReturnValue(ok(result()));
    await render(<RateScreen />);

    await openSaveSheet();
    await fireEvent.press(within(screen.getByTestId('save-choice')).getByRole('button', { name: 'Cancel' }));

    expect(mockedSaveOutfit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});

test('a failed save keeps the typed name for the next try', async () => {
  mockedRate.mockReturnValue(ok(result()));
  mockedSaveOutfit.mockResolvedValueOnce({ ok: false, error: 'network' }).mockResolvedValueOnce({ ok: true });
  await render(<RateScreen />);

  await saveFromSheet('Save', 'Friday dinner');
  expect(await screen.findByText("Couldn't connect. Check your internet and try again.")).toBeOnTheScreen();

  await openSaveSheet();
  expect(within(screen.getByTestId('save-choice')).getByLabelText('Name (optional)').props.value).toBe('Friday dinner');
  await fireEvent.press(within(screen.getByTestId('save-choice')).getByRole('button', { name: 'Save' }));
  expect(mockedSaveOutfit).toHaveBeenLastCalledWith([TOP, SKIRT, HEELS], 78, { name: 'Friday dinner', occasion: 'office' });
});
