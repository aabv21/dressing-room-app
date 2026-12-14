// The newest challenge on this device, per account in kv `challenge.v1.<userId>` (the `<name>.<id>` shape,
// so account deletion clears it): Stats and the challenge screen read it offline and share it.
import { useMemo, useSyncExternalStore } from 'react';

import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import { kvGet, kvSet, parseJson } from '../lib/kv';
import { isChallengeKind, type Challenge } from './challengeKinds';

/** `challenge: null` is a stored "none yet", unlike nothing stored at all. */
export type StoredChallenge = { challenge: Challenge | null };

export function challengeKey(userId: string): string {
  return `challenge.v1.${userId}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const stampOrNull = (value: unknown): boolean => value === null || typeof value === 'string';

function isChallenge(value: unknown): value is Challenge {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    isChallengeKind(value.kind) &&
    typeof value.target === 'number' &&
    typeof value.startsOn === 'string' &&
    DAY.test(value.startsOn) &&
    typeof value.endsOn === 'string' &&
    DAY.test(value.endsOn) &&
    stampOrNull(value.pausedAt) &&
    stampOrNull(value.completedAt) &&
    stampOrNull(value.endedAt)
  );
}

const isStored = (value: unknown): value is StoredChallenge => isRecord(value) && (value.challenge === null || isChallenge(value.challenge));

export function readStoredChallenge(userId: string): StoredChallenge | null {
  return parseJson(kvGet(challengeKey(userId)), isStored);
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Every `useStoredChallenge` reader re-renders. */
export function storeChallenge(userId: string, challenge: Challenge | null): void {
  kvSet(challengeKey(userId), JSON.stringify({ challenge }));
  for (const listener of listeners) listener();
}

export function useStoredChallenge(userId: string | null): StoredChallenge | null {
  const raw = useSyncExternalStore(subscribe, () => (userId === null ? null : kvGet(challengeKey(userId))));
  return useMemo(() => parseJson(raw, isStored), [raw]);
}
