// Stand-ins for the outfit AI client, repository and suggestion feedback in suites that render the
// root layout, a whole route tree (which lands on Today) or the Closet tab (whose Saved segment logs
// wears), but don't test outfits. The real modules load the Supabase client at import time. Use with:
//
//   jest.mock('../outfits/aiClient', () => require('../test/outfitClientsMock'));
//   jest.mock('../outfits/outfitRepository', () => require('../test/outfitClientsMock'));
//   jest.mock('../outfits/suggestionFeedback', () => require('../test/outfitClientsMock'));
//
// The AI calls never settle, so Today stays on its loading card; the writes succeed, into `fakeBackend`.
import { fakeBackend } from './fakeBackend';

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

export const fetchLuckyList = jest.fn(never);
export const rateOutfit = jest.fn(never);
export const logWear = jest.fn(fakeBackend.outfits.logWear);
export const saveOutfit = jest.fn(fakeBackend.outfits.saveOutfit);
export const dismissOutfit = jest.fn(fakeBackend.feedback.dismissOutfit);
export const stopSuggesting = jest.fn(fakeBackend.feedback.stopSuggesting);
export const undismissOutfit = jest.fn(fakeBackend.feedback.undismissOutfit);
export const resumeSuggesting = jest.fn(fakeBackend.feedback.resumeSuggesting);
export const countDismissed = jest.fn(fakeBackend.feedback.countDismissed);
export const restoreDismissed = jest.fn(fakeBackend.feedback.restoreDismissed);
