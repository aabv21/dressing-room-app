/** @jest-environment node */
// The calendar's native config: read-only on Android, no reminders on iOS, and the usage strings App Review
// reads name what the app does with the events (docs/native-config.md#calendar).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Fixed files inside this repo.
const readJson = (path: string): unknown => JSON.parse(readFileSync(`${root}${path}`, 'utf8')) as unknown;

type Locale = { ios: Record<string, string> };
type Plugin = string | [string, Record<string, unknown>];
type AppJson = { expo: { plugins: Plugin[]; android: { blockedPermissions?: string[] } } };

const app = readJson('app.json') as AppJson;
const en = readJson('locales/en.json') as Locale;
const es = readJson('locales/es.json') as Locale;

function calendarPlugin(): Record<string, unknown> | undefined {
  const plugin = app.expo.plugins.find((entry) => Array.isArray(entry) && entry[0] === 'expo-calendar');
  return Array.isArray(plugin) ? plugin[1] : undefined;
}

test('expo-calendar asks for calendar access with the English string and never for reminders', () => {
  expect(calendarPlugin()).toEqual({
    calendarPermission: en.ios.NSCalendarsFullAccessUsageDescription,
    remindersPermission: false,
  });
});

test('Android may read the calendar but never write it', () => {
  expect(app.expo.android.blockedPermissions).toContain('android.permission.WRITE_CALENDAR');
  expect(app.expo.android.blockedPermissions).not.toContain('android.permission.READ_CALENDAR');
});

test('both iOS calendar keys exist in both languages, equal, and say the events stay on the phone', () => {
  for (const locale of [en, es]) {
    expect(locale.ios.NSCalendarsFullAccessUsageDescription).toBeDefined();
    expect(locale.ios.NSCalendarsUsageDescription).toBe(locale.ios.NSCalendarsFullAccessUsageDescription);
    expect(Object.keys(locale.ios).filter((key) => key.startsWith('NSReminders'))).toEqual([]);
  }
  expect(en.ios.NSCalendarsFullAccessUsageDescription).toMatch(/occasion/);
  expect(en.ios.NSCalendarsFullAccessUsageDescription).toMatch(/never leave your phone/);
  expect(es.ios.NSCalendarsFullAccessUsageDescription).toMatch(/ocasión/);
  expect(es.ios.NSCalendarsFullAccessUsageDescription).toMatch(/nunca salen de tu teléfono/);
});
