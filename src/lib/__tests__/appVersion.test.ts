const mockNative: { version: string | null } = { version: '1.2.0' };
const mockConfig: { expoConfig: { version?: string } | null } = { expoConfig: { version: '1.3.0' } };
const mockUpdates: { updateId: string | null; channel: string | null } = { updateId: null, channel: null };
// Getters: the factories run before these objects are initialized.
jest.mock('expo-application', () => ({
  get nativeApplicationVersion() {
    return mockNative.version;
  },
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockConfig.expoConfig;
    },
  },
}));
jest.mock('expo-updates', () => ({
  get updateId() {
    return mockUpdates.updateId;
  },
  get channel() {
    return mockUpdates.channel;
  },
}));

import { compareVersions, installedVersion, isBelowMinimum, runningUpdate } from '../appVersion';

beforeEach(() => {
  mockNative.version = '1.2.0';
  mockConfig.expoConfig = { version: '1.3.0' };
  mockUpdates.updateId = null;
  mockUpdates.channel = null;
});

describe('installedVersion', () => {
  test("a release build reports the binary's own version, not an update's config", () => {
    expect(installedVersion(false)).toBe('1.2.0');
  });

  test("a dev build reports app.json's version: the native one is the last prebuild's", () => {
    expect(installedVersion(true)).toBe('1.3.0');
  });

  test('a release build without a native version falls back to the config, then to nothing', () => {
    mockNative.version = null;
    expect(installedVersion(false)).toBe('1.3.0');
    mockConfig.expoConfig = null;
    expect(installedVersion(false)).toBeNull();
  });
});

test('runningUpdate names the update and channel, or nothing in a dev or embedded-only build', () => {
  expect(runningUpdate()).toEqual({ updateId: null, channel: null });
  mockUpdates.updateId = '3f2a9c1b-0000-4000-8000-000000000000';
  mockUpdates.channel = 'preview';
  expect(runningUpdate()).toEqual({ updateId: '3f2a9c1b-0000-4000-8000-000000000000', channel: 'preview' });
});

describe('compareVersions', () => {
  test.each([
    ['1.10.0', '1.9.0', 1],
    ['1.2.0', '1.2.0', 0],
    ['1.99.99', '2.0.0', -1],
    ['1.2.1', '1.2.0', 1],
    ['0.0.1', '0.1.0', -1],
  ])('compares %s with %s numerically → %i', (a, b, expected) => {
    expect(compareVersions(a, b)).toBe(expected);
  });

  test.each(['1.2', '1.2.0-beta', 'v1.2.0', '', ' 1.2.0', '1.2.0.4', 'a.b.c'])('%j is not a version it compares', (odd) => {
    expect(compareVersions(odd, '1.0.0')).toBeNull();
    expect(compareVersions('1.0.0', odd)).toBeNull();
  });
});

describe('isBelowMinimum', () => {
  test('only a clean numeric version below the minimum blocks', () => {
    expect(isBelowMinimum('1.0.0', '1.2.0')).toBe(true);
    expect(isBelowMinimum('1.9.9', '1.10.0')).toBe(true);
    expect(isBelowMinimum('1.2.0', '1.2.0')).toBe(false);
    expect(isBelowMinimum('1.3.0', '1.2.0')).toBe(false);
  });

  test.each([
    [null, '1.2.0'],
    ['1.0.0', null],
    ['1.0', '1.2.0'],
    ['1.0.0-beta', '1.2.0'],
    ['1.0.0', 'v1.2.0'],
    ['', '1.2.0'],
  ])('installed %j against %j never blocks', (installed, minimum) => {
    expect(isBelowMinimum(installed, minimum)).toBe(false);
  });
});
