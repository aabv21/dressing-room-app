// Removes polls 7 days past their expiry, images first through Storage, then their rows; called daily by the
// poll-cleanup pg_cron job through pg_net with the Vault secret (docs/api.md#poll-sweep). Logs carry counts only.

import type { PollSweepEnv, ServiceEnv } from '../_shared/env.ts';
import { isRecord, UUID } from '../_shared/guards.ts';
import { fetchWithDeadline, mapLimit, reply, secretMatches } from '../_shared/http.ts';
import { LIST_CONCURRENCY, listPollImages, pollImagePath, removeObjects } from '../_shared/photoStore.ts';
import { POLL_MAX_OPTIONS, POLL_MIN_OPTIONS } from '../_shared/pollRules.ts';
import { POSTGREST_TIMEOUT_MS, restJson, serviceHeaders, UpstreamError } from '../_shared/rest.ts';

export type PollSweepDeps = { env: ServiceEnv & PollSweepEnv; fetch: typeof fetch };

/** Polls per batch: one Storage remove call (at most 400 images) and one delete. */
export const SWEEP_BATCH = 100;
/** Batches per run; a backlog bigger than that waits for the next day's run. */
export const SWEEP_BATCHES = 5;

type Due = { id: string; userId: string; optionCount: number };

function parseDue(row: unknown): Due {
  if (
    !isRecord(row) ||
    typeof row.id !== 'string' ||
    !UUID.test(row.id) ||
    typeof row.user_id !== 'string' ||
    !UUID.test(row.user_id) ||
    typeof row.option_count !== 'number' ||
    !Number.isInteger(row.option_count) ||
    row.option_count < POLL_MIN_OPTIONS ||
    row.option_count > POLL_MAX_OPTIONS
  ) {
    throw new UpstreamError('polls_to_sweep: unexpected row');
  }
  return { id: row.id, userId: row.user_id, optionCount: row.option_count };
}

async function duePolls(deps: PollSweepDeps): Promise<Due[]> {
  const rows = await restJson(deps.fetch, `${deps.env.supabaseUrl}/rest/v1/rpc/polls_to_sweep`, {
    method: 'POST',
    headers: { ...serviceHeaders(deps.env), 'content-type': 'application/json' },
    body: JSON.stringify({ p_limit: SWEEP_BATCH }),
  });
  if (!Array.isArray(rows)) throw new UpstreamError('polls_to_sweep: not an array');
  return (rows as unknown[]).map(parseDue);
}

async function deleteRows(deps: PollSweepDeps, ids: readonly string[]): Promise<void> {
  const response = await fetchWithDeadline(
    deps.fetch,
    `${deps.env.supabaseUrl}/rest/v1/polls?id=in.(${ids.join(',')})`,
    { method: 'DELETE', headers: { ...serviceHeaders(deps.env), prefer: 'return=minimal' } },
    POSTGREST_TIMEOUT_MS,
  );
  if (!response.ok) throw new UpstreamError(`polls delete: HTTP ${String(response.status)}`);
}

export async function handlePollSweep(request: Request, deps: PollSweepDeps): Promise<Response> {
  if (request.method !== 'POST') return reply('invalid', 405, { error: 'method_not_allowed' });
  if (!secretMatches(request.headers.get('x-webhook-secret'), deps.env.pollSweepSecret)) {
    return reply('unauthorized', 401, { error: 'unauthorized' });
  }
  let swept = 0;
  try {
    for (let batch = 0; batch < SWEEP_BATCHES; batch += 1) {
      const due = await duePolls(deps);
      if (due.length === 0) break;
      // Images before rows: a row left behind is retried tomorrow, an image without its row never would be. The
      // folder's listing catches any other file in it, so nothing outlives the row.
      const listed = await mapLimit(due, LIST_CONCURRENCY, (poll) => listPollImages(deps.env, deps.fetch, poll.userId, poll.id));
      const expected = due.flatMap((poll) => Array.from({ length: poll.optionCount }, (_, index) => pollImagePath(poll.userId, poll.id, index + 1)));
      await removeObjects(deps.env, deps.fetch, [...new Set([...expected, ...listed.flat()])]);
      await deleteRows(deps, due.map((poll) => poll.id));
      swept += due.length;
    }
  } catch {
    return reply('error', 500, { error: 'internal' }, { swept: String(swept) });
  }
  return reply('swept', 200, { swept }, { swept: String(swept) });
}
