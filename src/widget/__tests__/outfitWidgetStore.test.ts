// Off Android (Jest runs as iOS) the store is the no-op twin, which must never load expo-widgets.
jest.mock('expo-widgets', () => {
  throw new Error('expo-widgets loaded off Android');
});

import { armOutfitWidget, clearOutfitWidget, publishOutfitWidget } from '../outfitWidgetStore';

test('off Android, arming, publishing and clearing do nothing, without loading expo-widgets', async () => {
  armOutfitWidget('user-1');
  await expect(
    publishOutfitWidget({ userId: 'user-1', day: '2026-12-14', locale: 'en', pieces: [], weather: null, worn: false }),
  ).resolves.toBeUndefined();
  await expect(clearOutfitWidget()).resolves.toBeUndefined();
});
