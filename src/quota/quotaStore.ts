// The day's quota status, cached in memory for every reader: fetched in the background, never awaited
// by a screen, marked stale by each AI call (docs/app.md#quota-srcquota).
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { localDate } from '../lib/localDate';
import { useOnResume } from '../lib/useOnResume';
import { fetchQuotaStatus, type QuotaCount, type QuotaKind, type QuotaStatus } from './quotaClient';

/** How long an answer is reused without an AI call in between. */
export const QUOTA_TTL_MS = 60_000;

type State = { day: string | null; status: QuotaStatus | null; fetchedAt: number; stale: boolean; failed: boolean };

const EMPTY: State = { day: null, status: null, fetchedAt: 0, stale: false, failed: false };

let state: State = EMPTY;
let inFlight = false;
// A use during a fetch: that answer may predate it, so fetch once more after it.
let again = false;
// Bumped by `forgetQuota`, so an answer for the previous account is dropped.
let generation = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function current(day: string): QuotaStatus | null {
  return state.day === day ? state.status : null;
}

function refresh(force: boolean): void {
  if (inFlight) {
    if (force) again = true;
    return;
  }
  const day = localDate();
  if (!force && current(day) !== null && !state.stale && Date.now() - state.fetchedAt < QUOTA_TTL_MS) return;
  inFlight = true;
  if (state.failed) {
    state = { ...state, failed: false };
    emit();
  }
  const asked = generation;
  fetchQuotaStatus(day)
    .then(
      (status) => {
        if (asked !== generation) return;
        state = { day, status, fetchedAt: Date.now(), stale: false, failed: false };
      },
      () => {
        if (asked !== generation) return;
        state = { ...state, failed: true };
      },
    )
    .finally(() => {
      if (asked !== generation) return;
      inFlight = false;
      emit();
      if (again) {
        again = false;
        refresh(true);
      }
    });
}

/** After an AI call: a 429 shows `kind` spent at once; either way the next read fetches again. */
export function noteQuotaUse(kind: QuotaKind, overQuota: boolean): void {
  const count = state.status?.get(kind);
  if (overQuota && state.status !== null && count !== undefined) {
    state = { ...state, status: new Map(state.status).set(kind, { ...count, used: Math.max(count.used, count.limit) }) };
  }
  state = { ...state, stale: true };
  emit();
  if (listeners.size > 0) refresh(true);
}

/** The account changed or signed out. */
export function forgetQuota(): void {
  generation += 1;
  state = EMPTY;
  inFlight = false;
  again = false;
  emit();
}

/**
 * Checks whether a read is due on mount, on each focus (tabs stay mounted) and back in the foreground:
 * a new local day, a use since, or an answer over a minute old reads again.
 */
function useRefreshWhenSeen(): void {
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) refresh(false);
  }, [focused]);
  useOnResume(() => {
    refresh(false);
  });
}

/** One kind's count for today, null until known; starts a background fetch when due. */
export function useQuota(kind: QuotaKind): QuotaCount | null {
  const count = useSyncExternalStore(subscribe, () => current(localDate())?.get(kind) ?? null);
  useRefreshWhenSeen();
  return count;
}

/** Every kind's count for today (null until known), whether the last read failed, and a retry. */
export function useQuotaStatus(): { status: QuotaStatus | null; failed: boolean; retry: () => void } {
  const snapshot = useSyncExternalStore(subscribe, () => state);
  useRefreshWhenSeen();
  const retry = useCallback(() => {
    refresh(true);
  }, []);
  const status = snapshot.day === localDate() ? snapshot.status : null;
  return { status, failed: snapshot.failed && status === null, retry };
}
