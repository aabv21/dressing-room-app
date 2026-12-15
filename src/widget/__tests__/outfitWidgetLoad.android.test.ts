// The widget's native side loads only when the store first needs it, and a module that fails to load
// leaves the app working: the store does nothing for the rest of the process.
jest.mock('expo-widgets', () => {
  throw new Error('ExpoWidgets native module missing');
});
jest.mock('../OutfitWidget.android', () => {
  throw new Error('ExpoWidgets native module missing');
});

import { armOutfitWidget, clearOutfitWidget, publishOutfitWidget } from '../outfitWidgetStore.android';

test("importing the store loads neither expo-widgets nor the layout, and a failed load makes it a no-op", async () => {
  armOutfitWidget('user-1');

  await expect(
    publishOutfitWidget({ userId: 'user-1', day: '2026-12-14', locale: 'en', pieces: [], weather: null, worn: false }),
  ).resolves.toBeUndefined();
  await expect(clearOutfitWidget()).resolves.toBeUndefined();
});
