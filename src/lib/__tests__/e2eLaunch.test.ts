import { LogBox, Platform } from 'react-native';

import { isE2eLaunch, quietDevToastsForE2e } from '../e2eLaunch';

// Jest has no native SettingsManager; the test sets what the user defaults hold.
const mockSettings = new Map<string, unknown>();
let mockSettingsMissing = false;
jest.mock('react-native/Libraries/Settings/Settings', () => ({
  __esModule: true,
  default: {
    get: (key: string): unknown => {
      if (mockSettingsMissing) throw new Error("TurboModuleRegistry: 'SettingsManager' could not be found");
      return mockSettings.get(key);
    },
  },
}));

// Nor an ExpoLinking module; the test sets the link the app was launched with.
let mockLinkingUrl: string | null = null;
let mockLinkingMissing = false;
jest.mock('expo-linking', () => ({
  getLinkingURL: (): string | null => {
    if (mockLinkingMissing) throw new Error("Cannot find native module 'ExpoLinking'");
    return mockLinkingUrl;
  },
}));

const originalOs = Platform.OS;
const globals = globalThis as unknown as { __DEV__: boolean };
const dev = globals.__DEV__;

afterEach(() => {
  mockSettings.clear();
  mockSettingsMissing = false;
  mockLinkingUrl = null;
  mockLinkingMissing = false;
  Platform.OS = originalOs;
  globals.__DEV__ = dev;
  jest.restoreAllMocks();
});

describe('in a release build', () => {
  beforeEach(() => {
    globals.__DEV__ = false;
  });

  test('no launch is an e2e launch, whatever opened it', () => {
    mockSettings.set('e2e', '1');
    expect(isE2eLaunch()).toBe(false);
    Platform.OS = 'android';
    mockLinkingUrl = 'dressingroom://?e2e=1';
    expect(isE2eLaunch()).toBe(false);
  });

  test('the warning toasts stay', () => {
    mockSettings.set('e2e', '1');
    const ignoreAll = jest.spyOn(LogBox, 'ignoreAllLogs').mockImplementation(() => undefined);
    quietDevToastsForE2e();
    expect(ignoreAll).not.toHaveBeenCalled();
  });
});

describe('on iOS', () => {
  test('an e2e launch is one Maestro started with `-e2e 1`', () => {
    mockSettings.set('e2e', '1');
    expect(isE2eLaunch()).toBe(true);
  });

  test('any other launch is not', () => {
    expect(isE2eLaunch()).toBe(false);
    mockSettings.set('e2e', '0');
    expect(isE2eLaunch()).toBe(false);
  });

  test('a runtime without the native settings module is not an e2e launch', () => {
    mockSettingsMissing = true;
    expect(isE2eLaunch()).toBe(false);
  });

  test('an e2e launch hides the dev warning toasts that cover the anchored CTAs', () => {
    mockSettings.set('e2e', '1');
    const ignoreAll = jest.spyOn(LogBox, 'ignoreAllLogs').mockImplementation(() => undefined);
    quietDevToastsForE2e();
    expect(ignoreAll).toHaveBeenCalledWith(true);
  });

  test('a normal launch keeps them', () => {
    const ignoreAll = jest.spyOn(LogBox, 'ignoreAllLogs').mockImplementation(() => undefined);
    quietDevToastsForE2e();
    expect(ignoreAll).not.toHaveBeenCalled();
  });
});

describe('on Android', () => {
  beforeEach(() => {
    Platform.OS = 'android';
  });

  test('an e2e launch is one Maestro opened with the `e2e=1` link', () => {
    mockLinkingUrl = 'dressingroom://?e2e=1';
    expect(isE2eLaunch()).toBe(true);
  });

  test.each([null, 'dressingroom://', 'dressingroom://?e2e=0', 'dressingroom://garment/1?ref=share'])(
    'a launch from %p is not',
    (url) => {
      mockLinkingUrl = url;
      expect(isE2eLaunch()).toBe(false);
    },
  );

  test('an unparsable launch link is not an e2e launch', () => {
    mockLinkingUrl = 'not a url';
    expect(isE2eLaunch()).toBe(false);
  });

  test('a runtime without the native linking module is not an e2e launch', () => {
    mockLinkingMissing = true;
    expect(isE2eLaunch()).toBe(false);
  });

  test("the iOS user default doesn't count", () => {
    mockSettings.set('e2e', '1');
    expect(isE2eLaunch()).toBe(false);
  });

  test('an e2e launch hides the dev warning toasts', () => {
    mockLinkingUrl = 'dressingroom://?e2e=1';
    const ignoreAll = jest.spyOn(LogBox, 'ignoreAllLogs').mockImplementation(() => undefined);
    quietDevToastsForE2e();
    expect(ignoreAll).toHaveBeenCalledWith(true);
  });
});
