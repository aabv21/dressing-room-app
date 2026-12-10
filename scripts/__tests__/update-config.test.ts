/** @jest-environment node */
// EAS Update's config: the build's version, a fingerprint runtime, the project's update URL, a launch
// that never waits for the network, and one channel per build profile.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Fixed files inside this repo.
const readJson = (path: string): unknown => JSON.parse(readFileSync(`${root}${path}`, 'utf8')) as unknown;

type AppJson = {
  expo: {
    version: string;
    runtimeVersion?: unknown;
    updates?: { url?: string; checkAutomatically?: string; fallbackToCacheTimeout?: number };
    extra: { eas: { projectId: string } };
    ios: Record<string, unknown>;
    android: Record<string, unknown>;
  };
};
type EasJson = { build: Record<string, { channel?: string }> };

const app = (readJson('app.json') as AppJson).expo;
const eas = readJson('eas.json') as EasJson;

test('the build reports 1.2.0, and EAS still owns the build numbers', () => {
  expect(app.version).toBe('1.2.0');
  expect(app.ios).not.toHaveProperty('buildNumber');
  expect(app.android).not.toHaveProperty('versionCode');
});

test('updates reach only builds with the same native fingerprint, from this EAS project', () => {
  expect(app.runtimeVersion).toEqual({ policy: 'fingerprint' });
  expect(app.updates?.url).toBe(`https://u.expo.dev/${app.extra.eas.projectId}`);
  expect(app.extra.eas.projectId).toBe('c917e118-7b03-4b77-976b-d3c6eb089147');
});

test('native checks at every launch, whatever the JavaScript state, and never makes launch wait', () => {
  // A render error that keeps the app on its error screen still gets the fix at the next launch.
  expect(app.updates?.checkAutomatically).toBe('ON_LOAD');
  expect(app.updates?.fallbackToCacheTimeout).toBe(0);
});

test('each build profile listens to its own channel', () => {
  expect(eas.build.preview?.channel).toBe('preview');
  expect(eas.build.production?.channel).toBe('production');
});
