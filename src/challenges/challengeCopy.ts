// A challenge's words: its name with the target, how its kind counts, and its progress.
import { pluralKey, type MessageKey } from '../i18n';
import type { Challenge, ChallengeKind } from './challengeKinds';
import type { Unavailable } from './challengeRules';

type Translate = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

/** "Wear 5 pieces you haven't worn in 3 months". */
export function challengeTitle({ kind, target }: Pick<Challenge, 'kind' | 'target'>, t: Translate): string {
  return t(pluralKey(`challenge.name.${kind}` as const, target), { count: target });
}

/** The picker's name for the kind: "Forgotten pieces". */
export const kindName = (kind: ChallengeKind, t: Translate): string => t(`challenge.kind.${kind}.name` as const);

/** How the kind counts, in one sentence. */
export const kindHow = (kind: ChallengeKind, t: Translate): string => t(`challenge.kind.${kind}.how` as const);

export const unavailableText = ({ unavailable }: Unavailable, t: Translate): string => t(`challenge.unavailable.${unavailable}` as const);

/** "2 of 5 pieces", or "25% of 40%". */
export function progressText(kind: ChallengeKind, done: number, target: number, t: Translate): string {
  return t(pluralKey(`challenge.progress.${kind}` as const, target), { done, count: target });
}
