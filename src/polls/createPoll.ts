// Publishing a poll: its images up to the user's own folder, then poll-create, then the link's token kept on this
// phone. A refusal takes the images back down; a lost answer leaves them, since the poll may exist.
import { invokePollCreate, removePollImages, uploadPollImages, type CreatePollError, type CreatePollOutcome } from './pollRepository';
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
};

export type CreatePollSteps = {
  upload: (userId: string, pollId: string, images: readonly Uint8Array<ArrayBuffer>[]) => Promise<boolean>;
  invoke: (body: Record<string, unknown>) => Promise<CreatePollOutcome>;
  store: (userId: string, pollId: string, token: string) => void;
  cleanup: (userId: string, pollId: string, count: number) => Promise<void>;
};

export type CreatePollResult = { ok: true; pollId: string; token: string } | { ok: false; error: CreatePollError };

const STEPS: CreatePollSteps = {
  upload: (userId, pollId, images) => uploadPollImages(userId, pollId, images),
  invoke: (body) => invokePollCreate(body),
  store: storePollToken,
  cleanup: (userId, pollId, count) => removePollImages(userId, pollId, count),
};

export async function createPoll(input: CreatePollInput, steps: CreatePollSteps = STEPS): Promise<CreatePollResult> {
  const { userId, pollId, images } = input;
  if (!(await steps.upload(userId, pollId, images))) {
    await steps.cleanup(userId, pollId, images.length);
    return { ok: false, error: 'network' };
  }
  const outcome = await steps.invoke({ pollId, question: input.question, options: images.length, hours: input.hours, day: input.day });
  if (!outcome.ok) {
    if (outcome.error !== 'network') await steps.cleanup(userId, pollId, images.length);
    return outcome;
  }
  steps.store(userId, pollId, outcome.result.token);
  return { ok: true, pollId, token: outcome.result.token };
}
