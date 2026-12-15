// Runs the widget layout the way the widget runtime does: Babel turns the `'widget'` function into a string,
// which is evaluated with only the runtime's globals, so a reference to anything outside it fails here.
jest.mock('expo-widgets', () => ({ createWidget: jest.fn(() => ({ updateSnapshot: jest.fn() })) }));
jest.mock('@expo/ui/jetpack-compose', () => ({}));
jest.mock('@expo/ui/jetpack-compose/modifiers', () => ({}));

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createWidget } from 'expo-widgets';

import { widgetPalettes } from '../../ui/theme';
import { outfitWidgetLayout } from '../OutfitWidget.android';
import { initialWidgetProps, WIDGET_URL, type OutfitWidgetProps } from '../widgetProps';

type Modifier = { $type: string; args: unknown[] };
type WidgetNode = { type: string; key: unknown; props: Record<string, unknown> & { modifiers?: Modifier[] } };

const COMPONENTS = ['Box', 'Column', 'Image', 'Row', 'Spacer', 'Text'];
const MODIFIERS = ['background', 'cornerRadius', 'fillMaxSize', 'fillMaxWidth', 'height', 'openURL', 'padding', 'paddingAll', 'size', 'width'];

/** The layout rendered with `props`, as the widget runtime's `eval('(' + layout + ')')` would. */
function render(props: OutfitWidgetProps, colorScheme: 'light' | 'dark' = 'light'): WidgetNode {
  const element = (type: unknown, config: Record<string, unknown>, key?: unknown): unknown => ({ type, key, props: config });
  const globals = new Map<string, unknown>([
    ['_jsx', element],
    ['_jsxs', element],
    ['_Fragment', 'Fragment'],
    ...COMPONENTS.map((name): [string, unknown] => [name, name]),
    ...MODIFIERS.map((name): [string, unknown] => [name, (...args: unknown[]): Modifier => ({ $type: name, args })]),
  ]);
  const source = outfitWidgetLayout as unknown as string;
  const evaluate = new Function(...globals.keys(), `return (${source});`) as (...values: unknown[]) => (
    props: OutfitWidgetProps,
    environment: { colorScheme: 'light' | 'dark' },
  ) => WidgetNode;
  return evaluate(...globals.values())(props, { colorScheme });
}

function all(node: unknown, type: string): WidgetNode[] {
  if (Array.isArray(node)) return node.flatMap((child) => all(child, type));
  if (node === null || typeof node !== 'object') return [];
  const widgetNode = node as WidgetNode;
  return [...(widgetNode.type === type ? [widgetNode] : []), ...all(widgetNode.props.children, type)];
}

const texts = (node: WidgetNode): unknown[] => all(node, 'Text').map((text) => text.props.children);
const modifier = (node: WidgetNode, type: string): Modifier | undefined => node.props.modifiers?.find((entry) => entry.$type === type);

const outfit: OutfitWidgetProps = {
  ...initialWidgetProps,
  kind: 'outfit',
  day: '2026-12-14',
  title: "Today's outfit",
  line: 'Mon, Dec 14 · 24 °C, sunny',
  staleLine: "Mon, Dec 14 · Open for today's",
  photos: [
    { uri: 'file:///data/ExpoWidgets/outfit/a-1.webp', label: 'Blouse · White' },
    { uri: null, label: 'Jeans · Blue' },
    { uri: 'file:///data/ExpoWidgets/outfit/c-2.webp', label: 'Sneakers · White' },
  ],
};

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-14T09:00:00') });
});

afterEach(() => {
  jest.useRealTimers();
});

test('the layout reaches the widget runtime as a string of its own, registered under the app.json name', () => {
  expect(typeof outfitWidgetLayout).toBe('string');
  expect(createWidget).toHaveBeenCalledWith('OutfitWidget', outfitWidgetLayout, initialWidgetProps);
});

test('the empty state shows only its message, with no photo', () => {
  const root = render({ ...initialWidgetProps, message: 'Open Dressing Room' });

  expect(texts(root)).toEqual(['Open Dressing Room']);
  expect(all(root, 'Image')).toEqual([]);
});

test("the widget opens Today with one tap, whatever it shows", () => {
  expect(modifier(render(initialWidgetProps), 'openURL')?.args).toEqual([WIDGET_URL]);
  expect(modifier(render(outfit), 'openURL')?.args).toEqual([WIDGET_URL]);
  expect(WIDGET_URL).toBe('dressingroom://');
});

test("today's snapshot shows its title, the day and weather, and one photo per piece with its label", () => {
  const root = render(outfit);

  expect(texts(root)).toEqual(["Today's outfit", 'Mon, Dec 14 · 24 °C, sunny', 'Jeans · Blue']);
  const images = all(root, 'Image');
  expect(images.map((image) => image.props.source)).toEqual([
    { uri: 'file:///data/ExpoWidgets/outfit/a-1.webp' },
    { uri: 'file:///data/ExpoWidgets/outfit/c-2.webp' },
  ]);
  expect(images.map((image) => image.props.contentDescription)).toEqual(['Blouse · White', 'Sneakers · White']);
  expect(images.every((image) => image.props.alpha === 1)).toBe(true);
});

test('a piece without a photo gets a tile with its name instead, so TalkBack still reads every piece', () => {
  const tiles = all(render(outfit), 'Box');

  expect(tiles).toHaveLength(3);
  expect(all(tiles[1], 'Image')).toEqual([]);
  const label = all(tiles[1], 'Text');
  expect(label.map((text) => text.props.children)).toEqual(['Jeans · Blue']);
  expect(label[0]?.props.color).toBe(widgetPalettes.light.tileText);
  expect(all(tiles[0], 'Text')).toEqual([]);
});

/** A modifier's numbers on `node`, e.g. `size(48, 48)` → [48, 48]. */
const numbers = (node: WidgetNode | undefined, type: string): number[] => (modifier(node ?? ({ props: {} } as WidgetNode), type)?.args ?? []) as number[];

test("four pieces fit the smallest size app.json declares, which a launcher may grant (SizeMode.Exact clips the rest)", () => {
  type Entry = string | [string, { widgets: { android: { minWidth: number; minHeight: number } }[] }];
  const plugins = (JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'app.json'), 'utf8')) as { expo: { plugins: Entry[] } }).expo.plugins;
  const entry = plugins.find((plugin): plugin is Exclude<Entry, string> => Array.isArray(plugin) && plugin[0].startsWith('expo-widgets'));
  const { minWidth, minHeight } = entry?.[1].widgets[0]?.android ?? { minWidth: 0, minHeight: 0 };
  const four = { ...outfit, photos: [...outfit.photos, { uri: null, label: 'Bag' }] };
  const root = render(four);
  const [padding = 0] = numbers(root, 'paddingAll');
  const row = all(root, 'Row')[0];
  const rowChildren = ((row?.props.children ?? []) as WidgetNode[]).flat();
  const rowWidth = rowChildren.reduce((sum, child) => sum + (numbers(child, 'size')[0] ?? numbers(child, 'width')[0] ?? 0), 0);
  const tile = numbers(all(root, 'Box')[0], 'size')[1] ?? 0;
  const gap = all(root, 'Spacer').map((spacer) => numbers(spacer, 'height')[0] ?? 0).reduce((a, b) => a + b, 0);
  // A line of text is about 1.35 times its size in sp, at the default font scale.
  const text = (four.sizes.title + four.sizes.line) * 1.35;

  expect(rowChildren.filter((child) => child.type === 'Box')).toHaveLength(4);
  expect(2 * padding + rowWidth).toBeLessThanOrEqual(minWidth);
  expect(2 * padding + text + gap + tile).toBeLessThanOrEqual(minHeight);
});

test('the outfit fills the cell with its block centered, since the launcher may grant more than the minimum', () => {
  const root = render(outfit);

  expect(modifier(root, 'fillMaxSize')).toBeDefined();
  expect(root.props).toMatchObject({ horizontalAlignment: 'center', verticalArrangement: 'center' });
  const [title, line] = all(root, 'Text');
  expect(title?.props.style).toMatchObject({ textAlign: 'center' });
  expect(line?.props.style).toMatchObject({ textAlign: 'center' });
});

test("drawn on a later day, the snapshot shows its date and \"Open for today's\" over dimmed photos", () => {
  jest.setSystemTime(new Date('2026-12-15T07:30:00'));
  const root = render(outfit);

  expect(texts(root)).toEqual(["Today's outfit", "Mon, Dec 14 · Open for today's", 'Jeans · Blue']);
  expect(all(root, 'Image').every((image) => typeof image.props.alpha === 'number' && image.props.alpha < 1)).toBe(true);
});

test("the widget takes the phone's scheme when it's drawn", () => {
  expect(modifier(render(outfit, 'light'), 'background')?.args).toEqual([widgetPalettes.light.surface]);
  expect(modifier(render(outfit, 'dark'), 'background')?.args).toEqual([widgetPalettes.dark.surface]);
  expect(all(render(outfit, 'dark'), 'Text').map((text) => text.props.color)).toEqual([
    widgetPalettes.dark.ink,
    widgetPalettes.dark.muted,
    widgetPalettes.dark.tileText,
  ]);
});
