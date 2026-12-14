// The challenge Stats and the challenge screen share: read on focus, kept in kv for offline, written
// through the repository, and completed once its progress reaches the target (docs/app.md#challenges-srcchallenges).
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import type { Garment } from '../closet/garmentRepository';
import { useI18n } from '../i18n';
import { useUndoWindowMs } from '../outfits/undoWindow';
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
import { challengeProgress, challengeState, completesAfterEnd, resumedEnd, shownChallenge, type ChallengeState } from './challengeRules';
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
  /** How many reloads were asked for; with the focus, it retries a completion that failed. */
  reloads: number;
  /** `input.id` is the screen's, kept across retries of one pick, so a retried start finds its own row. */
  start: (input: NewChallenge, today: string) => Promise<StartResult>;
  pause: (today: string) => Promise<WriteResult | null>;
  resume: (today: string) => Promise<WriteResult | null>;
  end: () => Promise<WriteResult | null>;
};

/** Bumped by every stored write, so a read that began before one never overwrites it. */
let writes = 0;

function storeWrite(userId: string, challenge: Challenge): void {
  writes += 1;
  storeChallenge(userId, challenge);
}

export function useChallenge({ enabled }: { enabled: boolean }): ChallengeApi {
  const { userId } = useAuth();
  const stored = useStoredChallenge(userId);
  const [read, setRead] = useState<'pending' | 'fresh' | 'offline' | 'failed'>('pending');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled || userId === null) return undefined;
    let current = true;
    const began = writes;
    fetchLatestChallenge().then(
      (challenge) => {
        if (began === writes) storeChallenge(userId, challenge);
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
      if (result.ok && userId !== null) storeWrite(userId, result.challenge);
    },
    [userId],
  );

  const start = useCallback(
    async (input: NewChallenge, today: string): Promise<StartResult> => {
      // A challenge past its end is still open in the table until something closes it.
      const lapsed = challenge !== null && challengeState(challenge, today) === 'ended' && challenge.endedAt === null;
      const result = await startChallenge(input, lapsed ? challenge.id : null);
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

  const pause = useCallback((today: string) => write((current) => pauseChallenge(current.id, today)), [write]);
  const resume = useCallback((today: string) => write((current) => resumeChallenge(current.id, resumedEnd(current, today), today)), [write]);
  const end = useCallback(() => write((current) => endChallenge(current.id)), [write]);

  return {
    challenge,
    loaded: stored !== null,
    failed: read === 'failed' && stored === null,
    offline: read === 'offline',
    reload,
    reloads: attempt,
    start,
    pause,
    resume,
    end,
  };
}

/** Completions in flight, so Stats and the screen mounted together record one. */
const completing = new Set<string>();

/**
 * The shown challenge (`shownChallenge`), its state and progress; null progress until the wears load. `retry`
 * changes on a focus or reload, so a completion that failed is tried again.
 */
export function useChallengeStatus(
  challenge: Challenge | null,
  garments: readonly Garment[],
  wears: readonly WearWithItems[] | null,
  today: string,
  retry = 0,
): { shown: Challenge | null; state: ChallengeState | null; done: number | null } {
  const { userId } = useAuth();
  const { t } = useI18n();
  const undoWindow = useUndoWindowMs();
  const shown = shownChallenge(challenge, today);
  const state = shown === null ? null : challengeState(shown, today);
  const done = useMemo(
    () => (shown === null || wears === null ? null : challengeProgress(shown, garments, wears, today)),
    [shown, garments, wears, today],
  );
  // Past its end, a challenge that reached its goal inside its window still completes (the app may not have
  // been opened that day), unless its rule reads today's closet, which may have changed since.
  const lapsed = state === 'ended' && shown?.endedAt === null && shown.pausedAt === null && completesAfterEnd(shown.kind);
  const reached = shown !== null && (state === 'running' || lapsed) && done !== null && done >= shown.target;
  const id = shown?.id;
  // A donation can be undone for the undo window, so a let-go goal reached by one waits it out.
  const hold = shown?.kind === 'let_go' ? undoWindow : 0;

  useEffect(() => {
    if (!reached || id === undefined || userId === null) return undefined;
    const complete = (): void => {
      if (completing.has(id)) return;
      completing.add(id);
      void completeChallenge(id).then((result) => {
        completing.delete(id);
        if (!result.ok) return;
        storeWrite(userId, result.challenge);
        if (result.challenge.completedAt !== null) announceForAccessibility(t('challenge.completed.announce'));
      });
    };
    if (hold === 0) {
      complete();
      return undefined;
    }
    const timer = setTimeout(complete, hold);
    return () => {
      clearTimeout(timer);
    };
  }, [reached, id, userId, t, hold, retry]);

  return { shown, state, done };
}
