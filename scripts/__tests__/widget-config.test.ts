/** @jest-environment node */
// The home-screen widget's native config: only expo-widgets' Android half, so iOS gets no widget extension or app
// group, and the widget app.json declares is the one the layout registers (docs/native-config.md#home-screen-widget).
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Fixed files inside this repo.
const read = (path: string): string => readFileSync(`${root}${path}`, 'utf8');

type Plugin = string | [string, Record<string, unknown>];
type WidgetEntry = { name: string; android: { initialLayout: string } };
type AppJson = { expo: { plugins: Plugin[] } };

const ANDROID_HALF = 'expo-widgets/plugin/build/android/withAndroidWidgets';
const plugins = (JSON.parse(read('app.json')) as AppJson).expo.plugins;
const pluginName = (entry: Plugin): string => (Array.isArray(entry) ? entry[0] : entry);

function widgets(): WidgetEntry[] {
  const entry = plugins.find((plugin) => pluginName(plugin) === ANDROID_HALF);
  return Array.isArray(entry) ? (entry[1].widgets as WidgetEntry[]) : [];
}

test("app.json uses expo-widgets' Android half alone: the whole plugin adds an iOS extension and app group", () => {
  expect(plugins.map(pluginName)).toContain(ANDROID_HALF);
  expect(plugins.map(pluginName)).not.toContain('expo-widgets');
});

test("the Android half still exists at that path in the installed expo-widgets, as a plugin function", async () => {
  const path = createRequire(`${root}package.json`).resolve(ANDROID_HALF);
  const plugin = (await import(path)) as { default: { default?: unknown } | ((...args: unknown[]) => unknown) };
  const exported = typeof plugin.default === 'function' ? plugin.default : plugin.default.default;
  expect(typeof exported).toBe('function');
});

test('the one widget app.json declares is the one the layout registers, from a file that exists', () => {
  expect(widgets().map((widget) => widget.name)).toEqual(['OutfitWidget']);
  const layout = widgets()[0]?.android.initialLayout ?? '';
  expect(existsSync(`${root}${layout}`)).toBe(true);
  expect(read(layout)).toContain("createWidget('OutfitWidget', ");
});
