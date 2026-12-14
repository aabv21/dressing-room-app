import { act, renderHook } from '@testing-library/react-native';

import { allowUserKeys, kvGet, kvKeys, kvRemove, kvSet } from '../../lib/kv';
import type { Challenge } from '../challengeKinds';
import { challengeKey, readStoredChallenge, storeChallenge, useStoredChallenge } from '../challengeStore';

const USER = 'user-1';
const CHALLENGE: Challenge = {
  id: 'c-1',
  kind: 'rewear_forgotten',
  target: 5,
  startsOn: '2026-12-14',
  endsOn: '2026-12-31',
  pausedAt: null,
  completedAt: null,
  endedAt: null,
};

beforeEach(() => {
  for (const key of kvKeys()) kvRemove(key);
  allowUserKeys(USER);
});

test("the key has the per-user `<name>.<id>` shape, so the account's deletion clears it", () => {
  expect(challengeKey(USER)).toBe('challenge.v1.user-1');
});

test('a stored challenge, and a stored "none", read back; nothing stored is null', () => {
  expect(readStoredChallenge(USER)).toBeNull();
  storeChallenge(USER, CHALLENGE);
  expect(readStoredChallenge(USER)).toEqual({ challenge: CHALLENGE });
  expect(kvGet(challengeKey(USER))).not.toBeNull();
  storeChallenge(USER, null);
  expect(readStoredChallenge(USER)).toEqual({ challenge: null });
});

test('garbage, or a kind this version doesn’t know, reads as nothing stored', () => {
  kvSet(challengeKey(USER), 'not json');
  expect(readStoredChallenge(USER)).toBeNull();
  kvSet(challengeKey(USER), JSON.stringify({ challenge: { ...CHALLENGE, kind: 'surprise' } }));
  expect(readStoredChallenge(USER)).toBeNull();
  kvSet(challengeKey(USER), JSON.stringify({ challenge: { ...CHALLENGE, startsOn: 'tomorrow' } }));
  expect(readStoredChallenge(USER)).toBeNull();
});

test('every reader re-renders when the challenge is stored', async () => {
  const { result } = await renderHook(() => useStoredChallenge(USER));
  expect(result.current).toBeNull();

  await act(() => {
    storeChallenge(USER, CHALLENGE);
  });
  expect(result.current).toEqual({ challenge: CHALLENGE });

  const signedOut = await renderHook(() => useStoredChallenge(null));
  expect(signedOut.result.current).toBeNull();
});
