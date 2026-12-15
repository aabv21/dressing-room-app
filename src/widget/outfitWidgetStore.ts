// The home-screen widget is Android's (`outfitWidgetStore.android.ts`); elsewhere both calls do nothing, and
// nothing loads expo-widgets.
import type * as AndroidStore from './outfitWidgetStore.android';

export type { PublishInput, PublishPiece } from './outfitWidgetStore.android';

export const publishOutfitWidget: typeof AndroidStore.publishOutfitWidget = () => Promise.resolve();

export const clearOutfitWidget: typeof AndroidStore.clearOutfitWidget = () => Promise.resolve();
