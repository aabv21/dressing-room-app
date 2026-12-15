/** @jest-environment node */
// The home-screen widget's native config: only expo-widgets' Android half, so iOS gets no widget extension or app
// group, and the widget app.json declares is the one the layout registers (docs/native-config.md#home-screen-widget).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Fixed files inside this repo.
const read = (path: string): string => readFileSync(`${root}${path}`, 'utf8');

type Plugin = string | [string, Record<string, unknown>];
type WidgetEntry = { name: string; android: { initialLayout: string } };
type AppJson = { expo: { plugins: Plugin[] } };
type PackageJson = { expo?: { autolinking?: { ios?: { exclude?: string[] } } } };
type XmlNode = { $?: Record<string, string> } & Record<string, unknown>;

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

test("iOS doesn't link expo-widgets or @expo/ui: no pod, and none of expo-widgets' Metro build phases", () => {
  const exclude = (JSON.parse(read('package.json')) as PackageJson).expo?.autolinking?.ios?.exclude ?? [];
  expect(exclude).toEqual(expect.arrayContaining(['expo-widgets', '@expo/ui']));
});

test("the Android half adds the widget's receiver to the manifest prebuild writes", () => {
  // `expo config --type introspect` runs the plugins' manifest mods without writing `android/`.
  const cli = createRequire(`${root}package.json`).resolve('expo/bin/cli');
  const output = execFileSync(process.execPath, [cli, 'config', '--type', 'introspect', '--json'], {
    cwd: root,
    env: { ...process.env, EXPO_NO_DOTENV: '1' },
    encoding: 'utf8',
  });
  type Manifest = { manifest: { application: { receiver?: XmlNode[] }[] } };
  const config = JSON.parse(output) as { _internal: { modResults: { android: { manifest: Manifest } } } };
  const receivers = config._internal.modResults.android.manifest.manifest.application[0]?.receiver ?? [];
  const widget = receivers.find((receiver) => receiver.$?.['android:name'] === '.OutfitWidgetProvider');
  const metaData = (widget?.['meta-data'] ?? []) as XmlNode[];

  expect(widget?.$?.['android:exported']).toBe('true');
  expect(metaData.map((entry) => entry.$)).toEqual(
    expect.arrayContaining([
      { 'android:name': 'android.appwidget.provider', 'android:resource': '@xml/outfit_widget_info' },
      { 'android:name': 'expo.modules.widgets.NAME', 'android:value': 'OutfitWidget' },
    ]),
  );
}, 60_000);
