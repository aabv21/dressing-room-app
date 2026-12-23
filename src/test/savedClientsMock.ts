// Stand-ins for the saved-outfits repository in suites that render the Closet tab (or a route tree that
// lands on it) but don't test the Saved segment. The real module loads the Supabase client at import
// time. Use with:
//
//   jest.mock('../outfits/savedOutfits', () => require('../test/savedClientsMock'));
//
// The list read never settles, so Saved stays on its loading state; deletes and renames succeed, in `fakeBackend`.
import { fakeBackend } from './fakeBackend';

export const listSavedOutfits = jest.fn(() => new Promise<never>(() => undefined));
export const deleteSavedOutfit = jest.fn(fakeBackend.saved.deleteSavedOutfit);
export const renameSavedOutfit = jest.fn(fakeBackend.saved.renameSavedOutfit);
