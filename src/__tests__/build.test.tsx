// The Build tab (mockup 01 screen 2): slot rows, category chips for the active slot, the grid of
// available garments, and "How does it look?" once the outfit is complete; an outfit link prefills
// it, and a past day logs from it. Rendered directly with the closet mocked.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';

import BuildScreen from '../app/(tabs)/build';
import type { Garment } from '../closet/garmentRepository';
import { kvRemove } from '../lib/kv';
import { logWear } from '../outfits/outfitRepository';
import { queuedWears, wearQueueKey } from '../outfits/wearQueue';
import { garment } from '../test/garmentFixture';

const BLOUSE = '00000000-0000-4000-8000-000000000001';
const SKIRT = '00000000-0000-4000-8000-000000000002';
const SNEAKERS = '00000000-0000-4000-8000-000000000003';
const BOOTS = '00000000-0000-4000-8000-000000000004';
const HEELS = '00000000-0000-4000-8000-000000000005';
const DRESS = '00000000-0000-4000-8000-000000000006';
const BLAZER = '00000000-0000-4000-8000-000000000007';
const BAG = '00000000-0000-4000-8000-000000000008';
const LENT_SHIRT = '00000000-0000-4000-8000-000000000009';
const DONATED_JEANS = '00000000-0000-4000-8000-00000000000a';
const SAVED = '00000000-0000-4000-8000-0000000000aa';

const mockParams: { planFor?: string; logFor?: string; ids?: string; occasion?: string; saved?: string; link?: string } = {};
// Build's own navigation object: its params and focus, whichever screen is in front.
const mockNavigation = { setParams: jest.fn(), isFocused: jest.fn(() => true) };
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), setParams: jest.fn(), navigate: jest.fn() },
  useNavigation: () => mockNavigation,
  useLocalSearchParams: () => mockParams,
}));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-11-21' }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../outfits/outfitRepository', () => ({ logWear: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`), not a module-scoped import
jest.mock('@shopify/flash-list', () => require('../test/flashListMock'));

const mockCloset: { garments: Garment[]; status: 'loading' | 'ready' } = { garments: [], status: 'ready' };
const mockRefresh = jest.fn(() => Promise.resolve());
jest.mock('../closet/ClosetProvider', () => ({
  useCloset: () => ({
    garments: mockCloset.garments,
    thumbUrls: new Map<string, string>(),
    status: mockCloset.status,
    refresh: mockRefresh,
    replaceLocal: jest.fn(),
    removeLocal: jest.fn(),
  }),
}));

// The device's text size (iOS Dynamic Type, Android font scale).
const mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

const mockedPush = jest.mocked(router.push);

const done = { extraction_status: 'done', reviewed_at: '2026-11-08T12:00:00.000Z' } as const;
const CLOSET: Garment[] = [
  garment({ ...done, id: BLOUSE, category: 'blouse', colors: ['black'], wear_count: 9 }),
  garment({ ...done, id: SKIRT, category: 'skirt', colors: ['camel'], wear_count: 21 }),
  garment({ ...done, id: SNEAKERS, category: 'sneakers', colors: ['white'], wear_count: 30 }),
  garment({ ...done, id: BOOTS, category: 'boots', colors: ['brown'], wear_count: 12 }),
  garment({ ...done, id: HEELS, category: 'heels', colors: ['black'], wear_count: 6, status: 'laundry' }),
  garment({ ...done, id: DRESS, category: 'dress', colors: ['black'], wear_count: 2 }),
  garment({ ...done, id: BLAZER, category: 'blazer', colors: ['navy'], wear_count: 3 }),
  garment({ ...done, id: BAG, category: 'bag', colors: ['brown'], wear_count: 0 }),
  garment({ ...done, id: LENT_SHIRT, category: 'shirt', colors: ['white'], wear_count: 4, status: 'lent' }),
  garment({ ...done, id: DONATED_JEANS, category: 'jeans', colors: ['blue'], wear_count: 40, status: 'donated' }),
];

beforeEach(() => {
  mockCloset.garments = CLOSET;
  mockCloset.status = 'ready';
  for (const key of Object.keys(mockParams)) Reflect.deleteProperty(mockParams, key);
  jest.mocked(router.setParams).mockClear();
  jest.mocked(router.navigate).mockClear();
  mockNavigation.setParams.mockClear();
  mockNavigation.isFocused.mockReturnValue(true);
  mockedPush.mockClear();
  mockRefresh.mockClear();
  jest.mocked(logWear).mockReset();
  jest.mocked(randomUUID).mockReset().mockReturnValueOnce('wear-1').mockReturnValueOnce('wear-2');
  kvRemove(wearQueueKey('user-1'));
  mockWindow.fontScale = 1;
});

const row = (name: string | RegExp) => screen.getByRole('button', { name });
const cell = (name: string | RegExp) => screen.getByRole('button', { name });
// Disabled, the button says what's missing; complete, it's "How does it look?".
const cta = () => screen.getByRole('button', { name: /^(How does it look\?|Pick .+ to rate)$/ });

test('shows the title, the slot rows with placeholders, and the Top grid first', async () => {
  await render(<BuildScreen />);

  expect(screen.getByRole('header', { name: 'Build an outfit' })).toBeOnTheScreen();
  expect(row('Top, Pick one')).toBeSelected();
  expect(row('Bottom, Pick one')).not.toBeSelected();
  expect(row('Shoes, Pick one')).toBeOnTheScreen();
  expect(row('Outerwear · Accessories, optional')).toBeOnTheScreen();
  expect(cell('Blouse, 9 wears')).toBeOnTheScreen();
  expect(screen.queryByLabelText(/^Sneakers, /)).not.toBeOnTheScreen();
});

test('tapping the Shoes row then a sneaker cell marks Shoes ✓', async () => {
  await render(<BuildScreen />);

  await fireEvent.press(row('Shoes, Pick one'));
  expect(row('Shoes, Pick one')).toBeSelected();
  await fireEvent.press(cell('Sneakers, 30 wears'));

  expect(screen.getByText('Sneakers · White ✓')).toBeOnTheScreen();
  expect(row('Shoes, Sneakers · White ✓')).toBeOnTheScreen();
  expect(cell('Sneakers, 30 wears')).toBeSelected();
  expect(cell('Boots, 12 wears')).not.toBeSelected();
});

test('re-tapping the chosen cell clears the slot', async () => {
  await render(<BuildScreen />);

  await fireEvent.press(cell('Blouse, 9 wears'));
  await fireEvent.press(row('Top, Blouse · Black ✓'));
  await fireEvent.press(cell('Blouse, 9 wears'));

  expect(row('Top, Pick one')).toBeSelected();
});

test('the CTA is disabled until the outfit is complete, then pushes /rate with the 3 ids', async () => {
  await render(<BuildScreen />);
  expect(cta()).toBeDisabled();

  await fireEvent.press(cell('Blouse, 9 wears'));
  await fireEvent.press(row('Bottom, Pick one'));
  await fireEvent.press(cell('Skirt, 21 wears'));
  expect(cta()).toBeDisabled();

  await fireEvent.press(row('Shoes, Pick one'));
  await fireEvent.press(cell('Sneakers, 30 wears'));
  expect(cta()).toBeEnabled();

  await fireEvent.press(cta());
  expect(mockedPush).toHaveBeenCalledTimes(1);
  expect(mockedPush).toHaveBeenCalledWith({ pathname: '/rate', params: { ids: `${BLOUSE},${SKIRT},${SNEAKERS}` } });
});

test('garments in the laundry do not appear', async () => {
  await render(<BuildScreen />);

  await fireEvent.press(row('Shoes, Pick one'));

  expect(cell('Sneakers, 30 wears')).toBeOnTheScreen();
  expect(cell('Boots, 12 wears')).toBeOnTheScreen();
  expect(screen.queryByLabelText(/^Heels/)).not.toBeOnTheScreen();
  expect(screen.queryByRole('radio', { name: 'Heels' })).not.toBeOnTheScreen();
});

test('category chips filter the grid, and All shows every piece again', async () => {
  await render(<BuildScreen />);
  await fireEvent.press(row('Shoes, Pick one'));
  expect(screen.getByRole('radio', { name: 'All' })).toBeSelected();

  await fireEvent.press(screen.getByRole('radio', { name: 'Boots' }));
  expect(cell('Boots, 12 wears')).toBeOnTheScreen();
  expect(screen.queryByLabelText('Sneakers, 30 wears')).not.toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('radio', { name: 'All' }));
  expect(cell('Sneakers, 30 wears')).toBeOnTheScreen();
  expect(cell('Boots, 12 wears')).toBeOnTheScreen();
});

test('a slot change resets the category filter', async () => {
  await render(<BuildScreen />);
  await fireEvent.press(row('Shoes, Pick one'));
  await fireEvent.press(screen.getByRole('radio', { name: 'Boots' }));

  await fireEvent.press(row('Top, Pick one'));
  await fireEvent.press(row('Shoes, Pick one'));

  expect(screen.getByRole('radio', { name: 'All' })).toBeSelected();
  expect(cell('Sneakers, 30 wears')).toBeOnTheScreen();
});

test('a dress in the Bottom row replaces the top and bottom, and dress + shoes can be rated', async () => {
  await render(<BuildScreen />);
  await fireEvent.press(cell('Blouse, 9 wears'));
  await fireEvent.press(row('Bottom, Pick one'));
  await fireEvent.press(cell('Skirt, 21 wears'));

  await fireEvent.press(row('Bottom, Skirt · Camel ✓'));
  await fireEvent.press(cell('Dress, 2 wears'));

  expect(row('One-piece, Dress · Black ✓')).toBeOnTheScreen();
  expect(row('Shoes, Pick one')).toBeSelected();
  expect(screen.queryByRole('button', { name: /^Top, / })).not.toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /^Bottom, / })).not.toBeOnTheScreen();

  await fireEvent.press(row('Shoes, Pick one'));
  await fireEvent.press(cell('Boots, 12 wears'));
  await fireEvent.press(cta());
  expect(mockedPush).toHaveBeenCalledWith({ pathname: '/rate', params: { ids: `${DRESS},${BOOTS}` } });
});

test('the optional row takes outerwear and one accessory, all sent to /rate', async () => {
  await render(<BuildScreen />);
  await fireEvent.press(row('Outerwear · Accessories, optional'));
  await fireEvent.press(cell('Blazer, 3 wears'));
  await fireEvent.press(cell('Bag, never worn'));

  expect(screen.getByText('Blazer · Navy, Bag · Brown ✓')).toBeOnTheScreen();

  await fireEvent.press(row('Top, Pick one'));
  await fireEvent.press(cell('Blouse, 9 wears'));
  await fireEvent.press(row('Bottom, Pick one'));
  await fireEvent.press(cell('Skirt, 21 wears'));
  await fireEvent.press(row('Shoes, Pick one'));
  await fireEvent.press(cell('Sneakers, 30 wears'));
  await fireEvent.press(cta());

  expect(mockedPush).toHaveBeenCalledWith({
    pathname: '/rate',
    params: { ids: `${BLOUSE},${SKIRT},${BLAZER},${SNEAKERS},${BAG}` },
  });
});

test('a chosen piece sent to the laundry while the tab stays mounted leaves the outfit', async () => {
  const view = await render(<BuildScreen />);
  await fireEvent.press(row('Shoes, Pick one'));
  await fireEvent.press(cell('Sneakers, 30 wears'));
  expect(row('Shoes, Sneakers · White ✓')).toBeOnTheScreen();

  mockCloset.garments = CLOSET.map((item) => (item.id === SNEAKERS ? { ...item, status: 'laundry' } : item));
  await view.rerender(<BuildScreen />);

  expect(row('Shoes, Pick one')).toBeOnTheScreen();
  expect(screen.queryByLabelText(/^Sneakers, /)).not.toBeOnTheScreen();
});

test("a garment that leaves and returns to Build isn't selected again", async () => {
  const view = await render(<BuildScreen />);
  await fireEvent.press(row('Shoes, Pick one'));
  await fireEvent.press(cell('Sneakers, 30 wears'));

  mockCloset.garments = CLOSET.map((item) => (item.id === SNEAKERS ? { ...item, status: 'laundry' } : item));
  await view.rerender(<BuildScreen />);
  mockCloset.garments = CLOSET;
  await view.rerender(<BuildScreen />);

  // Back from the wash it's on offer again, but not picked behind the user's back.
  expect(row('Shoes, Pick one')).toBeOnTheScreen();
});

test('a slot with nothing available says so', async () => {
  mockCloset.garments = CLOSET.filter((item) => item.id !== BLOUSE);
  await render(<BuildScreen />);

  expect(screen.getByText('Nothing available for this slot. Add pieces in your closet.')).toBeOnTheScreen();
});

test('a slot row keeps its value on one line at the default text size, and stacks it whole under the label at the largest', async () => {
  await render(<BuildScreen />);
  expect(row('Top, Pick one')).toHaveStyle({ flexDirection: 'row' });
  expect(within(row('Top, Pick one')).getByText('Pick one').props.numberOfLines).toBe(1);

  mockWindow.fontScale = 3.1;
  await screen.rerender(<BuildScreen />);
  expect(row('Top, Pick one')).toHaveStyle({ flexDirection: 'column' });
  expect(within(row('Top, Pick one')).getByText('Pick one').props.numberOfLines).toBeUndefined();
});

test('picking a piece moves on to the next empty slot, and the optional row stays put', async () => {
  await render(<BuildScreen />);

  await fireEvent.press(cell('Blouse, 9 wears'));
  expect(row('Bottom, Pick one')).toBeSelected();
  await fireEvent.press(cell('Skirt, 21 wears'));
  expect(row('Shoes, Pick one')).toBeSelected();
  await fireEvent.press(cell('Sneakers, 30 wears'));
  // Nothing required left after Shoes: the row stays.
  expect(row('Shoes, Sneakers · White ✓')).toBeSelected();

  await fireEvent.press(row('Outerwear · Accessories, optional'));
  await fireEvent.press(cell('Blazer, 3 wears'));
  expect(row('Outerwear · Accessories, Blazer · Navy ✓')).toBeSelected();
});

test("the disabled rate button says what's missing", async () => {
  await render(<BuildScreen />);
  expect(screen.getByRole('button', { name: 'Pick a top, a bottom and shoes to rate' })).toBeDisabled();

  await fireEvent.press(cell('Blouse, 9 wears'));
  await fireEvent.press(cell('Skirt, 21 wears'));
  expect(screen.getByRole('button', { name: 'Pick shoes to rate' })).toBeDisabled();

  await fireEvent.press(cell('Sneakers, 30 wears'));
  expect(screen.getByRole('button', { name: 'How does it look?' })).toBeEnabled();
});

describe('planning from Build', () => {
  test('with a day to plan for, the button sends the outfit to the Plan screen instead of rating it', async () => {
    mockParams.planFor = '2026-11-24';
    await render(<BuildScreen />);

    expect(screen.getByText('Planning for Tue, Nov 24')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Pick a top, a bottom and shoes to plan' })).toBeDisabled();
    await fireEvent.press(cell('Blouse, 9 wears'));
    await fireEvent.press(cell('Skirt, 21 wears'));
    await fireEvent.press(cell('Sneakers, 30 wears'));
    await fireEvent.press(screen.getByRole('button', { name: 'Plan this outfit' }));

    expect(router.setParams).toHaveBeenCalledWith({ planFor: undefined });
    expect(mockedPush).toHaveBeenCalledWith({ pathname: '/plan', params: { day: '2026-11-24', ids: `${BLOUSE},${SKIRT},${SNEAKERS}` } });
  });

  test('Cancel goes back to rating; a day outside the planner’s window is ignored', async () => {
    mockParams.planFor = '2026-11-24';
    const view = await render(<BuildScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel planning' }));
    expect(router.setParams).toHaveBeenCalledWith({ planFor: undefined });

    mockParams.planFor = '2027-01-30';
    await view.rerender(<BuildScreen />);
    expect(screen.queryByText(/^Planning for/)).toBeNull();
    expect(cta()).toBeOnTheScreen();
  });
});

describe('an outfit opened from elsewhere ("Edit in Build")', () => {
  test('prefills the rows, says what was left out, and rates with the occasion', async () => {
    Object.assign(mockParams, { ids: `${BLOUSE},${HEELS},${SNEAKERS}`, occasion: 'office', link: '1' });
    await render(<BuildScreen />);

    expect(screen.getByText('Adjusting an outfit')).toBeOnTheScreen();
    expect(row('Top, Blouse · Black ✓')).toBeOnTheScreen();
    expect(row('Shoes, Sneakers · White ✓')).toBeOnTheScreen();
    // The heels are in the laundry: left out, with a note.
    expect(screen.getByText("1 piece isn't available, so it was left out.")).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Office' })).toBeSelected();

    await fireEvent.press(cell('Skirt, 21 wears'));
    await fireEvent.press(cta());
    expect(mockedPush).toHaveBeenCalledWith({
      pathname: '/rate',
      params: { ids: `${BLOUSE},${SKIRT},${SNEAKERS}`, occasion: 'office' },
    });
  });

  test('from a saved outfit it says so and hands the saved id on to the rating', async () => {
    Object.assign(mockParams, { ids: `${BLOUSE},${SKIRT},${SNEAKERS}`, saved: SAVED, link: '1' });
    await render(<BuildScreen />);

    expect(screen.getByText('Editing a saved outfit')).toBeOnTheScreen();
    expect(screen.queryByText(/left out/)).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'Home' }));
    await fireEvent.press(cta());

    expect(mockedPush).toHaveBeenCalledWith({
      pathname: '/rate',
      params: { ids: `${BLOUSE},${SKIRT},${SNEAKERS}`, occasion: 'home', saved: SAVED },
    });
  });

  test('a malformed id and a garment of someone else (not in the closet) are left out and counted', async () => {
    Object.assign(mockParams, { ids: `${BLOUSE},not-an-id,00000000-0000-4000-8000-0000000000ff`, saved: 'outfit-1', link: '1' });
    await render(<BuildScreen />);

    expect(screen.getByText("2 pieces aren't available, so they were left out.")).toBeOnTheScreen();
    // A malformed saved id is ignored: the plain "Adjusting" mode, rated without it.
    expect(screen.getByText('Adjusting an outfit')).toBeOnTheScreen();
  });

  test('Cancel clears the picks and the link', async () => {
    Object.assign(mockParams, { ids: `${BLOUSE},${SKIRT},${SNEAKERS}`, occasion: 'office', link: '1' });
    await render(<BuildScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Stop adjusting this outfit' }));

    expect(router.setParams).toHaveBeenCalledWith({ ids: undefined, occasion: undefined, saved: undefined, link: undefined });
    expect(row('Top, Pick one')).toBeOnTheScreen();
  });

  test('a new link starts over from its outfit, even after the picks changed', async () => {
    Object.assign(mockParams, { ids: `${BLOUSE},${SKIRT},${SNEAKERS}`, link: '1' });
    const view = await render(<BuildScreen />);
    await fireEvent.press(row('Shoes, Sneakers · White ✓'));
    await fireEvent.press(cell('Boots, 12 wears'));
    expect(row('Shoes, Boots · Brown ✓')).toBeOnTheScreen();

    mockParams.link = '2';
    await view.rerender(<BuildScreen />);

    expect(row('Shoes, Sneakers · White ✓')).toBeOnTheScreen();
  });
});

describe('switching between links', () => {
  test('an outfit opened while a past day was being logged starts from that outfit, not the picks', async () => {
    mockParams.logFor = '2026-11-19';
    const view = await render(<BuildScreen />);
    await fireEvent.press(cell('Shirt, Lent out, 4 wears'));

    delete mockParams.logFor;
    Object.assign(mockParams, { ids: `${BLOUSE},${SKIRT},${SNEAKERS}`, link: '1' });
    await view.rerender(<BuildScreen />);

    expect(row('Top, Blouse · Black ✓')).toBeOnTheScreen();
    expect(row('Shoes, Sneakers · White ✓')).toBeOnTheScreen();
  });

  test('a past day opened while adjusting an outfit starts empty', async () => {
    Object.assign(mockParams, { ids: `${BLOUSE},${SKIRT},${SNEAKERS}`, link: '1' });
    const view = await render(<BuildScreen />);

    for (const key of ['ids', 'link'] as const) Reflect.deleteProperty(mockParams, key);
    mockParams.logFor = '2026-11-19';
    await view.rerender(<BuildScreen />);

    expect(screen.getByText('Log a past day')).toBeOnTheScreen();
    expect(row('Top, Pick one')).toBeOnTheScreen();
    expect(row('Shoes, Pick one')).toBeOnTheScreen();
  });

  test("a past day's picks don't carry into planning a day", async () => {
    mockParams.logFor = '2026-11-19';
    const view = await render(<BuildScreen />);
    await fireEvent.press(cell('Blouse, 9 wears'));

    delete mockParams.logFor;
    mockParams.planFor = '2026-11-24';
    await view.rerender(<BuildScreen />);

    expect(screen.getByText('Planning for Tue, Nov 24')).toBeOnTheScreen();
    expect(row('Top, Pick one')).toBeOnTheScreen();
  });

  test('a link opened before the closet loads fills in once it has, leaving nothing out', async () => {
    mockCloset.garments = [];
    mockCloset.status = 'loading';
    Object.assign(mockParams, { ids: `${BLOUSE},${SKIRT},${SNEAKERS}`, link: '1' });
    const view = await render(<BuildScreen />);

    mockCloset.garments = CLOSET;
    mockCloset.status = 'ready';
    await view.rerender(<BuildScreen />);

    expect(row('Top, Blouse · Black ✓')).toBeOnTheScreen();
    expect(screen.queryByText(/left out/)).toBeNull();
  });
});

describe('logging a past day from Build', () => {
  const logButton = () => screen.getByRole('button', { name: /^(Log this outfit|Pick .+ to log)$/ });

  test('offers the 30 days before today with the linked one chosen, and every piece still in the closet', async () => {
    mockParams.logFor = '2026-11-19';
    await render(<BuildScreen />);

    expect(screen.getByText('Log a past day')).toBeOnTheScreen();
    const strip = screen.getByTestId('plan-days');
    expect(strip).toHaveProp('accessibilityLabel', 'Day to log');
    expect(within(strip).getAllByRole('radio')).toHaveLength(30);
    expect(screen.getByRole('radio', { name: 'Thu, Nov 19' })).toBeSelected();
    // A shirt lent out now can have been worn then (its badge says where it is); a donated piece has left the closet.
    expect(cell('Shirt, Lent out, 4 wears')).toBeOnTheScreen();
    await fireEvent.press(row('Bottom, Pick one'));
    expect(screen.queryByLabelText(/^Jeans/)).toBeNull();
    await fireEvent.press(row('Shoes, Pick one'));
    expect(cell('Heels, In the laundry, 6 wears')).toBeOnTheScreen();
    expect(logButton()).toBeDisabled();
  });

  test('logs the outfit on the chosen day with the occasion, then opens that day in the Diary', async () => {
    mockParams.logFor = '2026-11-19';
    jest.mocked(logWear).mockResolvedValue({ ok: true });
    await render(<BuildScreen />);

    await fireEvent.press(screen.getByRole('radio', { name: 'Tue, Nov 17' }));
    await fireEvent.press(cell('Shirt, Lent out, 4 wears'));
    await fireEvent.press(cell('Skirt, 21 wears'));
    await fireEvent.press(cell('Heels, In the laundry, 6 wears'));
    await fireEvent.press(screen.getByRole('radio', { name: 'Going out' }));
    await act(async () => {
      await fireEvent.press(logButton());
    });

    expect(logWear).toHaveBeenCalledWith({
      wearId: 'wear-1',
      garmentIds: [LENT_SHIRT, SKIRT, HEELS],
      wornOn: '2026-11-17',
      occasion: 'going_out',
      score: null,
    });
    expect(mockRefresh).toHaveBeenCalled();
    expect(mockNavigation.setParams).toHaveBeenCalledWith({ logFor: undefined });
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/closet', params: { segment: 'diary', day: '2026-11-17' } });
  });

  describe('while the wear is being sent', () => {
    async function startLogging(): Promise<{ view: Awaited<ReturnType<typeof render>>; finish: () => Promise<void> }> {
      mockParams.logFor = '2026-11-19';
      let answer: (value: { ok: true }) => void = () => undefined;
      jest.mocked(logWear).mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      const view = await render(<BuildScreen />);
      await fireEvent.press(cell('Blouse, 9 wears'));
      await fireEvent.press(cell('Skirt, 21 wears'));
      await fireEvent.press(cell('Sneakers, 30 wears'));
      await fireEvent.press(logButton());
      const finish = async () => {
        await act(async () => {
          answer({ ok: true });
          await Promise.resolve();
        });
      };
      return { view, finish };
    }

    test("leaving Build isn't undone: no jump to the Diary, and Build itself is cleared, so the day isn't logged twice", async () => {
      const { finish } = await startLogging();
      mockNavigation.isFocused.mockReturnValue(false);

      await finish();

      expect(router.navigate).not.toHaveBeenCalled();
      // `router.setParams` would clear the params of the screen in front.
      expect(router.setParams).not.toHaveBeenCalled();
      expect(mockNavigation.setParams).toHaveBeenCalledWith({ logFor: undefined });
      expect(row('Top, Pick one')).toBeOnTheScreen();
    });

    test("Cancel waits: it couldn't take the wear back", async () => {
      const { finish } = await startLogging();

      expect(screen.getByRole('button', { name: 'Cancel logging a past day' })).toBeDisabled();
      await finish();
    });

    test('an outfit opened to adjust meanwhile keeps its pieces', async () => {
      const { view, finish } = await startLogging();
      delete mockParams.logFor;
      Object.assign(mockParams, { ids: `${BLOUSE},${SKIRT},${BOOTS}`, link: '1' });
      await view.rerender(<BuildScreen />);

      await finish();

      expect(row('Shoes, Boots · Brown ✓')).toBeOnTheScreen();
      expect(router.navigate).not.toHaveBeenCalled();
    });
  });

  test('offline it queues the wear and still opens the Diary', async () => {
    mockParams.logFor = '2026-11-19';
    jest.mocked(logWear).mockResolvedValue({ ok: false, error: 'network' });
    await render(<BuildScreen />);

    await fireEvent.press(cell('Blouse, 9 wears'));
    await fireEvent.press(cell('Skirt, 21 wears'));
    await fireEvent.press(cell('Sneakers, 30 wears'));
    await act(async () => {
      await fireEvent.press(logButton());
    });

    expect(queuedWears('user-1').map((wear) => wear.wornOn)).toEqual(['2026-11-19']);
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/closet', params: { segment: 'diary', day: '2026-11-19' } });
  });

  test('a refused wear says so, keeps the picks, and a retry sends the same wear id', async () => {
    mockParams.logFor = '2026-11-19';
    jest.mocked(logWear).mockResolvedValueOnce({ ok: false, error: 'unknown' }).mockResolvedValueOnce({ ok: true });
    await render(<BuildScreen />);

    await fireEvent.press(cell('Blouse, 9 wears'));
    await fireEvent.press(cell('Skirt, 21 wears'));
    await fireEvent.press(cell('Sneakers, 30 wears'));
    await act(async () => {
      await fireEvent.press(logButton());
    });

    expect(screen.getByText('Something went wrong. Try again.')).toBeOnTheScreen();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(row('Top, Blouse · Black ✓')).toBeOnTheScreen();
    await act(async () => {
      await fireEvent.press(logButton());
    });
    expect(jest.mocked(logWear).mock.calls.map(([input]) => input.wearId)).toEqual(['wear-1', 'wear-1']);
  });

  test('Cancel goes back to rating today', async () => {
    mockParams.logFor = '2026-11-19';
    await render(<BuildScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel logging a past day' }));

    expect(router.setParams).toHaveBeenCalledWith({ logFor: undefined });
  });

  test('a day outside the last 30 (or today) is ignored', async () => {
    mockParams.logFor = '2026-11-21';
    await render(<BuildScreen />);

    expect(screen.queryByText('Log a past day')).toBeNull();
    expect(cta()).toBeOnTheScreen();
  });
});
