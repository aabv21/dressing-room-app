// Publishing a poll: its images up to the user's own folder, then poll-create, then the link's token kept on this
// phone. A refusal takes the images back down; an unclear answer leaves them, and a retry with the same id finds out.
import { POLL_MAX_OPTIONS } from '../../supabase/functions/_shared/pollRules.ts';
import {
  getPoll,
  invokePollCreate,
  removePollImages,
  uploadPollImages,
  type CreatePollError,
  type CreatePollOutcome,
  type UploadResult,
} from './pollRepository';
import type { PollQuestion } from './pollModel';
import { storePollToken } from './pollStore';

export type CreatePollInput = {
  userId: string;
  pollId: string;
  question: PollQuestion;
  hours: number;
  /** The phone's local day, which the quota counts on. */
  day: string;
  images: readonly Uint8Array<ArrayBuffer>[];
  /** This id's last try ended unclear: the poll may already exist. */
  retry: boolean;
};

export type CreatePollSteps = {
  upload: (userId: string, pollId: string, images: readonly Uint8Array<ArrayBuffer>[]) => Promise<UploadResult>;
  invoke: (body: Record<string, unknown>) => Promise<CreatePollOutcome>;
  /** Whether the poll exists; null when that can't be told now. */
  find: (pollId: string) => Promise<boolean | null>;
  store: (userId: string, pollId: string, token: string) => void;
  cleanup: (userId: string, pollId: string, count: number) => Promise<void>;
};

/**
 * `token` is null for a poll an earlier, unclear try made: its link was in the answer that was lost. `unclear`: the poll
 * may exist, so a retry should keep the same id.
 */
export type CreatePollResult = { ok: true; pollId: string; token: string | null } | { ok: false; error: CreatePollError; unclear: boolean };

const STEPS: CreatePollSteps = {
  upload: (userId, pollId, images) => uploadPollImages(userId, pollId, images),
  invoke: (body) => invokePollCreate(body),
  find: (pollId) => getPoll(pollId).then(
    (poll) => poll !== null,
    () => null,
  ),
  store: storePollToken,
  cleanup: (userId, pollId, count) => removePollImages(userId, pollId, count),
};

const isUnclear = (error: CreatePollError): boolean => error === 'network' || error === 'server';

export async function createPoll(input: CreatePollInput, steps: CreatePollSteps = STEPS): Promise<CreatePollResult> {
  const { userId, pollId, images } = input;
  if (input.retry) {
    const found = await steps.find(pollId);
    if (found === null) return { ok: false, error: 'network', unclear: true };
    if (found) return { ok: true, pollId, token: null };
    // The first try may have left other uploads (more options than now); poll-create wants exactly these.
    await steps.cleanup(userId, pollId, POLL_MAX_OPTIONS);
  }
  const uploaded = await steps.upload(userId, pollId, images);
  if (uploaded !== 'ok') {
    await steps.cleanup(userId, pollId, images.length);
    return uploaded === 'refused' ? { ok: false, error: 'upload_refused', unclear: false } : { ok: false, error: 'network', unclear: true };
  }
  const outcome = await steps.invoke({ pollId, question: input.question, options: images.length, hours: input.hours, day: input.day });
  if (!outcome.ok) {
    const unclear = isUnclear(outcome.error);
    if (!unclear) await steps.cleanup(userId, pollId, images.length);
    return { ok: false, error: outcome.error, unclear };
  }
  steps.store(userId, pollId, outcome.result.token);
  return { ok: true, pollId, token: outcome.result.token };
}
