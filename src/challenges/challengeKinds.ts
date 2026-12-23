// The challenge catalog and row shape, with no other import, so the repository loads anywhere (the
// integration tests run it under plain Node). Each kind's rule is in challengeRules.ts.
import type { Database } from '../lib/database.types';

export type ChallengeKind = Database['public']['Enums']['challenge_kind'];

/** The catalog, in the enum's order (the picker lists them this way). */
export const CHALLENGE_KINDS = [
  'log_days',
  'rewear_forgotten',
  'distinct_outfits',
  'every_shoe',
  'top_rated_again',
  'let_go',
  'color_variety',
  'closet_share',
] as const satisfies readonly ChallengeKind[];

/** How far past its start a resume may move a challenge's end: the table's check. */
export const MAX_SPAN_DAYS = 182;

export const isChallengeKind = (value: unknown): value is ChallengeKind => CHALLENGE_KINDS.some((kind) => kind === value);

export type Challenge = {
  id: string;
  kind: ChallengeKind;
  target: number;
  startsOn: string;
  endsOn: string;
  pausedAt: string | null;
  completedAt: string | null;
  endedAt: string | null;
};
