// The recap as an image: what it says, what it must never show, and a layout that holds whatever the
// pieces, their labels and their photos.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import type { Garment } from '../../closet/garmentRepository';
import { I18nProvider } from '../../i18n/I18nProvider';
import { kvSet } from '../../lib/kv';
import { garment } from '../../test/garmentFixture';
import { recapPeriod, type Recap } from '../recap';
import { RecapShareCard } from '../RecapShareCard';
import { palettes } from '../../ui/theme';

const mockScheme = jest.fn<'light' | 'dark', []>(() => 'light');
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: () => mockScheme() }));

const NOVEMBER = recapPeriod('lastMonth', '2026-12-10');
const YEAR = recapPeriod('year', '2026-12-10');

/** Every private field a garment can carry is set, so a leak of any would show. */
const PRIVATE = { price: 987, currency: 'USD', brand: 'Zzbrand', size: 'Zzsize', notes: 'Zznotes from Ana', wear_count: 21 } as const;
const JEANS = garment({ id: 'jeans', category: 'jeans', colors: ['blue'], ...PRIVATE });
const HOODIE = garment({ id: 'hoodie', category: 'hoodie', colors: ['navy'], ...PRIVATE });
const TANK = garment({ id: 'tank', category: 'tank_top', colors: ['olive'], ...PRIVATE });
const COAT = garment({ id: 'coat', category: 'coat', colors: ['green'], ...PRIVATE });

const top = (...garments: Garment[]): Recap['top'] => garments.map((g, index) => ({ garment: g, count: 12 - index }));
const data = (patch: Partial<Recap> = {}): Recap => ({
  outfits: 23,
  days: 18,
  top: top(JEANS, HOODIE, TANK),
  closet: { worn: 18, total: 52, pct: 35 },
  rediscovered: COAT,
  costs: [{ currency: 'USD', garment: JEANS, costPerWear: 47 }],
  bestMonth: null,
  ...patch,
});
const thumbs = (...garments: Garment[]) => new Map(garments.map((g) => [g.id, `https://signed/${g.id}/thumb.webp`]));

const settled = jest.fn();
async function show(recap: Recap, thumbUrls = thumbs(JEANS, HOODIE, TANK, COAT), period = NOVEMBER): Promise<void> {
  await render(
    <I18nProvider>
      <RecapShareCard recap={recap} period={period} thumbUrls={thumbUrls} onImageSettled={settled} />
    </I18nProvider>,
  );
}
const card = () => within(screen.getByTestId('recap-card'));
const texts = (): string[] => card().getAllByText(/./).map((node) => [node.props.children as unknown].flat().join(''));

beforeEach(() => {
  settled.mockClear();
  kvSet('locale-preference', 'system');
});

test('names the app and the period, with the figures, the pieces and the sentences', async () => {
  await show(data());

  expect(texts()).toEqual([
    'Dressing Room',
    'November 2026',
    '23',
    'outfits logged',
    '18',
    'days with an outfit',
    'What you wore most',
    'Jeans · Blue',
    '12 wears',
    expect.stringMatching(/ · Navy$/),
    '11 wears',
    expect.stringMatching(/ · Olive/),
    '10 wears',
    'You wore 35% of the pieces you had in November: 18 of 52.',
    'Back after 90 days or more without use: Coat · Green.',
  ]);
});

test('a year so far says so, with its busiest month', async () => {
  await show(data({ bestMonth: { month: '2026-11', outfits: 23 } }), undefined, YEAR);

  expect(card().getByText('2026 so far')).toBeOnTheScreen();
  expect(card().getByText('Your month with the most outfits: November, with 23.')).toBeOnTheScreen();
});

test('a screen reader hears it as one image, in sentences', async () => {
  await show(data({ top: top(JEANS), rediscovered: null }));

  expect(
    screen.getByRole('image', {
      name: 'Dressing Room, November 2026. You logged 23 outfits on 18 days. You wore this 12 times: Jeans · Blue. You wore 35% of the pieces you had in November: 18 of 52.',
    }),
  ).toBeOnTheScreen();
});

test('never shows money, brands, sizes or notes, and draws only garment thumbnails', async () => {
  await show(data());

  expect(texts().join(' ')).not.toMatch(/987|47|\$|USD|cost|Zz|Ana/i);
  const sources = card()
    .getAllByTestId(/^recap-image-/)
    .map((image) => JSON.stringify(image.props.source));
  expect(sources).toHaveLength(3);
  for (const id of ['jeans', 'hoodie', 'tank']) {
    expect(sources.filter((source) => source.includes(`https://signed/${id}/thumb.webp`))).toHaveLength(1);
  }
});

test.each([
  ['one piece', [JEANS]],
  ['two pieces', [JEANS, HOODIE]],
  ['three pieces', [JEANS, HOODIE, TANK]],
])('with %s, each has the same square and an equal share of the width', async (_case, garments) => {
  await show(data({ top: top(...garments) }));

  const columns = card().getAllByTestId(/^recap-piece-/);
  expect(columns).toHaveLength(garments.length);
  for (const column of columns) expect(column).toHaveStyle({ flex: 1 });
});

test('with no most-worn piece, the section is gone', async () => {
  await show(data({ top: [] }));

  expect(card().queryByText('What you wore most')).toBeNull();
  expect(card().queryAllByTestId(/^recap-piece-/)).toHaveLength(0);
  expect(card().getByText('23')).toBeOnTheScreen();
});

test('a missing photo and one that fails leave a placeholder in the same square', async () => {
  await show(data(), thumbs(JEANS, HOODIE));
  const placeholder = (id: string) => screen.queryByTestId(`recap-placeholder-${id}`, { includeHiddenElements: true });
  expect(placeholder('tank')).toBeOnTheScreen();
  expect(placeholder('hoodie')).toBeNull();

  await fireEvent(screen.getByTestId('recap-image-hoodie'), 'error', { nativeEvent: { error: 'unreachable' } });
  await fireEvent(screen.getByTestId('recap-image-jeans'), 'load', {
    nativeEvent: { source: { url: '', width: 1, height: 1, mediaType: null } },
  });

  expect(placeholder('hoodie')).toBeOnTheScreen();
  for (const id of ['jeans', 'hoodie', 'tank']) expect(screen.getByTestId(`recap-photo-${id}`)).toHaveStyle({ width: 88, height: 88 });
  expect(settled.mock.calls).toEqual([['hoodie'], ['jeans']]);
});

test("in Spanish no label is cut, and the image ignores the phone's text size", async () => {
  kvSet('locale-preference', 'es');
  await show(data());

  expect(card().getByText('Suéter con capucha · Azul marino')).toBeOnTheScreen();
  expect(card().getByText('Camiseta sin mangas · Verde oliva')).toBeOnTheScreen();
  for (const node of card().getAllByText(/./)) {
    expect(node.props.numberOfLines).toBeUndefined();
    expect(node.props.allowFontScaling).toBe(false);
  }
});

describe('under a dark phone', () => {
  beforeEach(() => {
    mockScheme.mockReturnValue('dark');
  });
  afterEach(() => {
    mockScheme.mockReturnValue('light');
  });

  test('the image keeps the light palette: it is a picture, not a screen', async () => {
    await show(data());

    expect(StyleSheet.flatten(screen.getByTestId('recap-card').props.style)).toMatchObject({ backgroundColor: palettes.light.tint });
    expect(StyleSheet.flatten(card().getByText('Dressing Room').props.style)).toMatchObject({ color: palettes.light.accentText });
  });
});
