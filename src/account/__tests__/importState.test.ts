import { allowUserKeys, kvGet, kvKeys, kvRemove, kvSet } from '../../lib/kv';
import type { ImportState } from '../closetImport';
import { forgetAccountOnDevice } from '../forgetAccount';
import { clearImportState, importStateKey, loadImportState, saveImportState } from '../importState';

const USER = '0b7f6d7e-1111-4c4c-9a9a-000000000001';

const STATE: ImportState = {
  version: 1,
  file: 'cbf43926-512',
  ids: { garments: [['10000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001']], outfits: [], wears: [], plans: [], trips: [], wishlist: [] },
  existing: { garments: [], outfits: [] },
  dropped: { garments: [], outfits: [] },
  queued: ['10000000-0000-4000-8000-000000000001'],
  done: [['lookup', { added: 0, alreadyThere: 0, skipped: 0 }]],
};

beforeEach(() => {
  for (const key of kvKeys()) kvRemove(key);
  // A deletion refuses the user's later writes for the process; each test starts from a live account.
  allowUserKeys(USER);
});

test("keeps the id map under the user's own key, so account deletion clears it", () => {
  saveImportState(USER, STATE);

  expect(importStateKey(USER)).toBe(`closetImport.${USER}`);
  expect(kvGet(`closetImport.${USER}`)).not.toBeNull();
  forgetAccountOnDevice(USER);
  expect(kvGet(`closetImport.${USER}`)).toBeNull();
});

test("reads back the state of the same file, and none of another file's", () => {
  saveImportState(USER, STATE);

  expect(loadImportState(USER, STATE.file)).toEqual(STATE);
  expect(loadImportState(USER, 'another-file')).toBeNull();
});

test('reads nothing from a value of another shape', () => {
  kvSet(importStateKey(USER), JSON.stringify({ ...STATE, ids: { garments: 'x' } }));
  expect(loadImportState(USER, STATE.file)).toBeNull();
  kvSet(importStateKey(USER), 'not json');
  expect(loadImportState(USER, STATE.file)).toBeNull();
});

test('clearImportState drops the map once an import has finished', () => {
  saveImportState(USER, STATE);

  clearImportState(USER);

  expect(kvGet(importStateKey(USER))).toBeNull();
});
