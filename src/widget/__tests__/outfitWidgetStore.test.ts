// Off Android (Jest runs as iOS) the store is the no-op twin, which must never load expo-widgets.
jest.mock('expo-widgets', () => {
  throw new Error('expo-widgets loaded off Android');
});

import { clearOutfitWidget, publishOutfitWidget } from '../outfitWidgetStore';

test('off Android, publishing and clearing do nothing, without loading expo-widgets', async () => {
  await expect(publishOutfitWidget({ day: '2026-12-14', locale: 'en', pieces: [], weather: null, worn: false })).resolves.toBeUndefined();
  await expect(clearOutfitWidget()).resolves.toBeUndefined();
});
