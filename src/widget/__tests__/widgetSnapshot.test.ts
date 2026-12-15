import { widgetPalettes } from '../../ui/theme';
import { emptySnapshot, MAX_WIDGET_PHOTOS, outfitSnapshot, type WidgetPiece } from '../widgetSnapshot';
import { WIDGET_URL } from '../widgetProps';

const SUNNY = { tempC: 23.6, condition: 'clear', band: 'mild', rain: false } as const;

const blouse: WidgetPiece = { category: 'blouse', colors: ['white'], photoUri: 'file:///w/blouse.webp' };
const jeans: WidgetPiece = { category: 'jeans', colors: ['blue'], photoUri: null };
const sneakers: WidgetPiece = { category: 'sneakers', colors: ['white'], photoUri: 'file:///w/sneakers.webp' };
const jacket: WidgetPiece = { category: 'jacket', colors: ['black'], photoUri: 'file:///w/jacket.webp' };
const bag: WidgetPiece = { category: 'bag', colors: [], photoUri: 'file:///w/bag.webp' };

test("today's outfit in English: the title, the short day with the weather, and the stale line", () => {
  const props = outfitSnapshot({ day: '2026-12-14', locale: 'en', pieces: [blouse, jeans, sneakers], weather: SUNNY, worn: false });

  expect(props).toMatchObject({
    kind: 'outfit',
    day: '2026-12-14',
    title: "Today's outfit",
    line: 'Mon, Dec 14 · 24 °C, sunny',
    staleLine: "Mon, Dec 14 · Open for today's",
    message: 'Open Dressing Room',
    url: WIDGET_URL,
    palettes: widgetPalettes,
  });
});

test('the same in Spanish, and a worn outfit says so', () => {
  const props = outfitSnapshot({ day: '2026-12-14', locale: 'es', pieces: [blouse, jeans, sneakers], weather: SUNNY, worn: true });

  expect(props.title).toBe('Hoy te pones');
  expect(props.line).toBe('Lun, 14 dic · 24 °C, soleado');
  expect(props.staleLine).toBe('Lun, 14 dic · Abre para ver el de hoy');
  expect(outfitSnapshot({ day: '2026-12-14', locale: 'es', pieces: [blouse], weather: SUNNY, worn: false }).title).toBe('Tu outfit de hoy');
  expect(outfitSnapshot({ day: '2026-12-14', locale: 'en', pieces: [blouse], weather: SUNNY, worn: true }).title).toBe('Wearing today');
});

test('without the weather the line is the day alone', () => {
  expect(outfitSnapshot({ day: '2026-12-14', locale: 'en', pieces: [blouse], weather: null, worn: false }).line).toBe('Mon, Dec 14');
});

test('each photo carries its copy and the piece name a screen reader reads, in slot order', () => {
  const props = outfitSnapshot({ day: '2026-12-14', locale: 'en', pieces: [sneakers, jeans, blouse], weather: null, worn: false });

  expect(props.photos).toEqual([
    { uri: 'file:///w/blouse.webp', label: 'Blouse · White' },
    { uri: null, label: 'Jeans · Blue' },
    { uri: 'file:///w/sneakers.webp', label: 'Sneakers · White' },
  ]);
});

test('an outfit with more than four pieces shows the first four in slot order', () => {
  const props = outfitSnapshot({ day: '2026-12-14', locale: 'en', pieces: [bag, sneakers, jeans, blouse, jacket], weather: null, worn: false });

  expect(MAX_WIDGET_PHOTOS).toBe(4);
  expect(props.photos.map((photo) => photo.label)).toEqual(['Jacket · Black', 'Blouse · White', 'Jeans · Blue', 'Sneakers · White']);
});

test('the empty snapshot names the app in the chosen language, with no day or photo', () => {
  expect(emptySnapshot('en')).toMatchObject({ kind: 'empty', day: null, message: 'Open Dressing Room', photos: [], url: WIDGET_URL });
  expect(emptySnapshot('es').message).toBe('Abrir Dressing Room');
});
