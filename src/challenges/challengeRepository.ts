// The user's challenge rows under RLS and the column grants (docs/api.md#tables-the-app-reads-and-writes).
// One open challenge per user is the table's own index; every rule lives in challengeRules.ts.
import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database } from '../lib/database.types';
import { runRequest, type RequestError, type RequestResult } from '../lib/requestResult';
import { supabase } from '../lib/supabase';
import { addDays } from '../stats/periods';
import { isChallengeKind, MAX_SPAN_DAYS, type Challenge, type ChallengeKind } from './challengeKinds';

type Client = SupabaseClient<Database>;

const COLUMNS = 'id, kind, target, starts_on, ends_on, paused_at, completed_at, ended_at';

type Row = Pick<Database['public']['Tables']['challenges']['Row'], 'id' | 'kind' | 'target' | 'starts_on' | 'ends_on' | 'paused_at' | 'completed_at' | 'ended_at'>;

/** Null for a kind this app version doesn't know (a newer app's). */
function challengeFrom(row: Row | undefined): Challenge | null {
  if (row === undefined || !isChallengeKind(row.kind)) return null;
  return {
    id: row.id,
    kind: row.kind,
    target: row.target,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    pausedAt: row.paused_at,
    completedAt: row.completed_at,
    endedAt: row.ended_at,
  };
}

/** The newest challenge, open or closed, or null; throws on failure. */
export async function fetchLatestChallenge(client: Client = supabase): Promise<Challenge | null> {
  const { data, error } = await client.from('challenges').select(COLUMNS).order('created_at', { ascending: false }).limit(1);
  if (error !== null) throw error;
  return challengeFrom(data[0]);
}

export type NewChallenge = { id: string; kind: ChallengeKind; target: number; startsOn: string; endsOn: string };

export type StartResult = { ok: true; challenge: Challenge } | { ok: false; error: RequestError | 'taken' };

export type WriteResult = { ok: true; challenge: Challenge } | { ok: false; error: RequestError };

/**
 * Closes `closeId` (a lapsed challenge, still open in the table) and inserts the new one. A `23505` is the
 * one-open index or a retried id: the newest row decides whether it's this start or another phone's.
 */
export async function startChallenge(input: NewChallenge, closeId: string | null, client: Client = supabase): Promise<StartResult> {
  if (closeId !== null) {
    const closed = await runRequest(() =>
      client.from('challenges').update({ ended_at: 'now', paused_at: null }).eq('id', closeId).is('completed_at', null).is('ended_at', null),
    );
    if (!closed.ok) return closed;
  }
  const answer: { row: Row | null; code: string | undefined } = { row: null, code: undefined };
  const inserted = await runRequest(
    async () => {
      const response = await client
        .from('challenges')
        .insert({ id: input.id, kind: input.kind, target: input.target, starts_on: input.startsOn, ends_on: input.endsOn })
        .select(COLUMNS)
        .single();
      answer.row = response.data;
      answer.code = response.error?.code;
      return response;
    },
    () => answer.row !== null,
  );
  if (inserted.ok) {
    const challenge = challengeFrom(answer.row ?? undefined);
    return challenge === null ? { ok: false, error: 'unknown' } : { ok: true, challenge };
  }
  if (answer.code !== '23505') return inserted;
  const latest = await fetchLatestChallenge(client).catch(() => null);
  return latest?.id === input.id ? { ok: true, challenge: latest } : { ok: false, error: 'taken' };
}

type Patch = Database['public']['Tables']['challenges']['Update'];

/** A day the row's `column` must reach: past it, the challenge has ended on the phone that writes. */
type Bound = { column: 'ends_on' | 'starts_on'; from: string } | null;

/** Updates the challenge while it's open (and paused or running, as asked); no row reached answers the newest one. */
async function updateOpen(id: string, patch: Patch, pause: 'running' | 'paused' | 'either', bound: Bound, client: Client): Promise<WriteResult> {
  const answer: { rows: Row[] } = { rows: [] };
  const result: RequestResult = await runRequest(async () => {
    let query = client.from('challenges').update(patch).eq('id', id).is('completed_at', null).is('ended_at', null);
    if (pause === 'running') query = query.is('paused_at', null);
    if (pause === 'paused') query = query.not('paused_at', 'is', null);
    if (bound !== null) query = query.gte(bound.column, bound.from);
    const response = await query.select(COLUMNS);
    answer.rows = response.data ?? [];
    return response;
  });
  if (!result.ok) return result;
  const updated = challengeFrom(answer.rows[0]);
  if (updated !== null) return { ok: true, challenge: updated };
  // Another phone closed, paused or resumed it first: show what's there.
  try {
    const latest = await fetchLatestChallenge(client);
    return latest === null ? { ok: false, error: 'unknown' } : { ok: true, challenge: latest };
  } catch {
    return { ok: false, error: 'network' };
  }
}

/** `today` is the phone's day: a challenge past its end has ended, and isn't paused. */
export function pauseChallenge(id: string, today: string, client: Client = supabase): Promise<WriteResult> {
  return updateOpen(id, { paused_at: 'now' }, 'running', { column: 'ends_on', from: today }, client);
}

/**
 * `endsOn` is `resumedEnd`'s: the end moved later by the days it rested. A paused challenge may be past its old
 * end; past the 182 days a resume can reach, it has ended.
 */
export function resumeChallenge(id: string, endsOn: string, today: string, client: Client = supabase): Promise<WriteResult> {
  return updateOpen(id, { paused_at: null, ends_on: endsOn }, 'paused', { column: 'starts_on', from: addDays(today, -MAX_SPAN_DAYS) }, client);
}

export function endChallenge(id: string, client: Client = supabase): Promise<WriteResult> {
  return updateOpen(id, { ended_at: 'now', paused_at: null }, 'either', null, client);
}

/** Only while not paused: a challenge paused on another phone meanwhile completes when it resumes. */
export function completeChallenge(id: string, client: Client = supabase): Promise<WriteResult> {
  return updateOpen(id, { completed_at: 'now' }, 'running', null, client);
}
