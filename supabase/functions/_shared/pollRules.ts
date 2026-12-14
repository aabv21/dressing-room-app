// What a poll may be, shared by the app and the functions: the database holds the same rules
// (`20261221120100_polls.sql`; docs/database.md#publicpolls).

/** `public.poll_question`, in order: fixed questions, so no free text reaches the public page. */
export const POLL_QUESTIONS = ['which_one', 'today', 'tonight', 'work', 'event'] as const;
export type PollQuestion = (typeof POLL_QUESTIONS)[number];

export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 4;
/** A poll lasts at most three days. */
export const POLL_MAX_HOURS = 72;

/** A link's token: 16 random bytes as unpadded base64url. */
export const POLL_TOKEN = /^[A-Za-z0-9_-]{22}$/;
