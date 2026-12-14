// The challenge Stats and the challenge screen share: read on focus, kept in kv for offline, written
// through the repository, and completed once its progress reaches the target (docs/app.md#challenges-srcchallenges).
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import type { Garment } from '../closet/garmentRepository';
import { useI18n } from '../i18n';
import type { WearWithItems } from '../stats/wearsRepository';
import { announceForAccessibility } from '../ui/a11y';
import {
  completeChallenge,
  endChallenge,
  fetchLatestChallenge,
  pauseChallenge,
  resumeChallenge,
  startChallenge,
  type NewChallenge,
  type StartResult,
  type WriteResult,
} from './challengeRepository';
import type { Challenge } from './challengeKinds';
import { challengeProgress, challengeState, resumedEnd, shownChallenge, type ChallengeState } from './challengeRules';
import { readStoredChallenge, storeChallenge, useStoredChallenge } from './challengeStore';

export type ChallengeApi = {
  /** The newest challenge, fresh or stored; null when there's none (or nothing loaded yet). */
  challenge: Challenge | null;
  /** Whether a read (now or earlier on this phone) has answered. */
  loaded: boolean;
  /** The read failed and nothing is stored. */
  failed: boolean;
  /** The read failed and the stored copy shows. */
  offline: boolean;
  reload: () => void;
  start: (input: Omit<NewChallenge, 'id'>, today: string) => Promise<StartResult>;
  pause: () => Promise<WriteResult | null>;
  resume: (today: string) => Promise<WriteResult | null>;
  end: () => Promise<WriteResult | null>;
};

export function useChallenge({ enabled }: { enabled: boolean }): ChallengeApi {
  const { userId } = useAuth();
  const stored = useStoredChallenge(userId);
  const [read, setRead] = useState<'pending' | 'fresh' | 'offline' | 'failed'>('pending');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled || userId === null) return undefined;
    let current = true;
    fetchLatestChallenge().then(
      (challenge) => {
        storeChallenge(userId, challenge);
        if (current) setRead('fresh');
      },
      () => {
        if (current) setRead(readStoredChallenge(userId) === null ? 'failed' : 'offline');
      },
    );
    return () => {
      current = false;
    };
  }, [enabled, userId, attempt]);

  const reload = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);

  const challenge = stored?.challenge ?? null;

  const keep = useCallback(
    (result: WriteResult | StartResult): void => {
      if (result.ok && userId !== null) storeChallenge(userId, result.challenge);
    },
    [userId],
  );

  const start = useCallback(
    async (input: Omit<NewChallenge, 'id'>, today: string): Promise<StartResult> => {
      // A challenge past its end is still open in the table until something closes it.
      const lapsed = challenge !== null && challengeState(challenge, today) === 'ended' && challenge.endedAt === null;
      const result = await startChallenge({ id: randomUUID(), ...input }, lapsed ? challenge.id : null);
      keep(result);
      if (!result.ok && result.error === 'taken') reload();
      return result;
    },
    [challenge, keep, reload],
  );

  const write = useCallback(
    async (run: (current: Challenge) => Promise<WriteResult>): Promise<WriteResult | null> => {
      if (challenge === null) return null;
      const result = await run(challenge);
      keep(result);
      return result;
    },
    [challenge, keep],
  );

  const pause = useCallback(() => write((current) => pauseChallenge(current.id)), [write]);
  const resume = useCallback((today: string) => write((current) => resumeChallenge(current.id, resumedEnd(current, today))), [write]);
  const end = useCallback(() => write((current) => endChallenge(current.id)), [write]);

  return {
    challenge,
    loaded: stored !== null,
    failed: read === 'failed' && stored === null,
    offline: read === 'offline',
    reload,
    start,
    pause,
    resume,
    end,
  };
}

/** Completions in flight, so Stats and the screen mounted together record one. */
const completing = new Set<string>();

/** The shown challenge (`shownChallenge`), its state and progress; null progress until the wears load. */
export function useChallengeStatus(
  challenge: Challenge | null,
  garments: readonly Garment[],
  wears: readonly WearWithItems[] | null,
  today: string,
): { shown: Challenge | null; state: ChallengeState | null; done: number | null } {
  const { userId } = useAuth();
  const { t } = useI18n();
  const shown = shownChallenge(challenge, today);
  const state = shown === null ? null : challengeState(shown, today);
  const done = useMemo(
    () => (shown === null || wears === null ? null : challengeProgress(shown, garments, wears, today)),
    [shown, garments, wears, today],
  );
  // Past its end, a challenge that reached its goal inside its window still completes: the app may not have
  // been opened on the day it got there. Progress never counts a day after the end.
  const countable = state === 'running' || (state === 'ended' && shown?.endedAt === null && shown.pausedAt === null);
  const reached = shown !== null && countable && done !== null && done >= shown.target;
  const id = shown?.id;

  useEffect(() => {
    if (!reached || id === undefined || userId === null || completing.has(id)) return;
    completing.add(id);
    void completeChallenge(id).then((result) => {
      completing.delete(id);
      if (!result.ok) return;
      storeChallenge(userId, result.challenge);
      if (result.challenge.completedAt !== null) announceForAccessibility(t('challenge.completed.announce'));
    });
  }, [reached, id, userId, t]);

  return { shown, state, done };
}
