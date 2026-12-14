// Publishes a poll whose images the app already uploaded (docs/api.md#poll-create): checks the owner's flag and the
// images, spends one `poll` use, then stores only the link token's hash. Logs carry outcome words only.

import type { ServiceEnv } from '../_shared/env.ts';
import { isIsoDate, isRecord, oneOf, UUID } from '../_shared/guards.ts';
import { callerOf, fetchWithDeadline, readJson, reply } from '../_shared/http.ts';
import { listPollImages, pollImagePath } from '../_shared/photoStore.ts';
import { POLL_MAX_HOURS, POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, POLL_QUESTIONS, type PollQuestion } from '../_shared/pollRules.ts';
import { newPollToken, pollTokenHash } from '../_shared/polls.ts';
import { consumeQuota } from '../_shared/quota.ts';
import { POSTGREST_TIMEOUT_MS, restJson, serviceHeaders, UpstreamError } from '../_shared/rest.ts';

export type PollCreateDeps = { env: ServiceEnv; fetch: typeof fetch; newToken?: () => string };

export type PollCreateResponse = { pollId: string; token: string; expiresAt: string };

type Input = { pollId: string; question: PollQuestion; options: number; hours: number; day: string | null };

const isCount = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function parseInput(body: unknown): Input | null {
  if (!isRecord(body)) return null;
  const { pollId, question, options, hours, day } = body;
  const asked = oneOf(POLL_QUESTIONS, question);
  if (typeof pollId !== 'string' || !UUID.test(pollId) || asked === null) return null;
  if (!isCount(options, POLL_MIN_OPTIONS, POLL_MAX_OPTIONS) || !isCount(hours, 1, POLL_MAX_HOURS)) return null;
  if (day !== undefined && day !== null && !isIsoDate(day)) return null;
  return { pollId: pollId.toLowerCase(), question: asked, options, hours, day: day ?? null };
}

const rpc = (env: ServiceEnv, name: string, body: unknown): [string, RequestInit] => [
  `${env.supabaseUrl}/rest/v1/rpc/${name}`,
  { method: 'POST', headers: { ...serviceHeaders(env), 'content-type': 'application/json' }, body: JSON.stringify(body) },
];

async function pollsEnabled(deps: PollCreateDeps): Promise<boolean> {
  const config = await restJson(deps.fetch, ...rpc(deps.env, 'public_app_config', {}));
  return isRecord(config) && config.polls === true;
}

/** Exactly `1.webp` to `n.webp`: a missing upload, or one left from a bigger attempt, isn't published. */
async function imagesReady(deps: PollCreateDeps, userId: string, input: Input): Promise<boolean> {
  const found = new Set(await listPollImages(deps.env, deps.fetch, userId, input.pollId));
  const wanted = Array.from({ length: input.options }, (_, index) => pollImagePath(userId, input.pollId, index + 1));
  return found.size === wanted.length && wanted.every((path) => found.has(path));
}

/** The stored poll's expiry; null when the id or the hash was used before. */
async function insertPoll(deps: PollCreateDeps, userId: string, input: Input, tokenHash: string): Promise<string | null> {
  const [url, init] = rpc(deps.env, 'create_poll', {
    p_id: input.pollId,
    p_user_id: userId,
    p_token_hash: tokenHash,
    p_question: input.question,
    p_option_count: input.options,
    p_hours: input.hours,
  });
  const response = await fetchWithDeadline(deps.fetch, url, init, POSTGREST_TIMEOUT_MS);
  if (response.status === 409) return null;
  if (!response.ok) throw new UpstreamError(`create_poll: HTTP ${String(response.status)}`);
  const created: unknown = await response.json();
  if (!isRecord(created) || typeof created.expires_at !== 'string') throw new UpstreamError('create_poll: unexpected answer');
  return created.expires_at;
}

export async function handlePollCreate(request: Request, deps: PollCreateDeps): Promise<Response> {
  if (request.method !== 'POST') return reply('invalid', 405, { error: 'method_not_allowed' });
  const caller = callerOf(request);
  if (caller === null) return reply('invalid', 401, { error: 'unauthorized' });
  const input = parseInput(await readJson(request));
  if (input === null) return reply('invalid', 400, { error: 'invalid' });
  const { userId } = caller;

  try {
    if (!(await pollsEnabled(deps))) return reply('disabled', 403, { error: 'disabled' });
    if (!(await imagesReady(deps, userId, input))) return reply('images_missing', 409, { error: 'images_missing' });
    if (!(await consumeQuota(deps.env, deps.fetch, userId, 'poll', input.day))) {
      return reply('over_quota', 429, { error: 'over_quota' });
    }
    const token = (deps.newToken ?? newPollToken)();
    const expiresAt = await insertPoll(deps, userId, input, await pollTokenHash(token));
    if (expiresAt === null) return reply('conflict', 409, { error: 'conflict' });
    const body: PollCreateResponse = { pollId: input.pollId, token, expiresAt };
    return reply('created', 200, body);
  } catch {
    return reply('error', 500, { error: 'internal' });
  }
}
