import Storage from 'expo-sqlite/kv-store';
import { Appearance } from 'react-native';

import { kvGet, kvRemove, kvSet } from '../../lib/kv';
import { APPEARANCE_PREFERENCE_KEY, applyAppearancePreference, readAppearancePreference, saveAppearancePreference } from '../appearance';

let setColorScheme: jest.SpyInstance;

beforeEach(() => {
  kvRemove(APPEARANCE_PREFERENCE_KEY);
  setColorScheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('the choice is a device-wide key, kept across accounts', () => {
  expect(APPEARANCE_PREFERENCE_KEY).toBe('appearance-preference');
});

test('nothing stored reads as following the system', () => {
  expect(readAppearancePreference()).toBe('system');
});

test.each(['system', 'light', 'dark'] as const)('a stored %s reads back', (preference) => {
  kvSet(APPEARANCE_PREFERENCE_KEY, preference);

  expect(readAppearancePreference()).toBe(preference);
});

test('an unknown stored value reads as following the system', () => {
  kvSet(APPEARANCE_PREFERENCE_KEY, 'sepia');

  expect(readAppearancePreference()).toBe('system');
});

test('an unreadable store reads as following the system instead of throwing', () => {
  jest.spyOn(Storage, 'getItemSync').mockImplementation(() => {
    throw new Error('database is locked');
  });

  expect(readAppearancePreference()).toBe('system');
});

test.each(['light', 'dark'] as const)('applying %s overrides the app scheme', (preference) => {
  applyAppearancePreference(preference);

  expect(setColorScheme).toHaveBeenCalledWith(preference);
});

test('applying system hands the scheme back to the phone', () => {
  applyAppearancePreference('system');

  expect(setColorScheme).toHaveBeenCalledWith('unspecified');
});

test('saving stores the choice and applies it at once', () => {
  saveAppearancePreference('dark');

  expect(kvGet(APPEARANCE_PREFERENCE_KEY)).toBe('dark');
  expect(setColorScheme).toHaveBeenCalledWith('dark');
});
