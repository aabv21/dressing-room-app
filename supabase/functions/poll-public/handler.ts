// The public poll page's one backend (docs/api.md#poll-public): views a poll and takes an anonymous vote, by the
// link's token only, for the page's origin only. No account and no caller id; logs carry outcome words only.

import type { PollEnv, ServiceEnv } from '../_shared/env.ts';
import { isRecord, oneOf, UUID } from '../_shared/guards.ts';
import { readBoundedText, reply } from '../_shared/http.ts';
import { pollImagePath, signedUrls } from '../_shared/photoStore.ts';
import { POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, POLL_QUESTIONS, type PollQuestion } from '../_shared/pollRules.ts';
import { allowedOrigins, clientNetwork, corsHeaders, ipHash, POLL_TOKEN, pollTokenHash } from '../_shared/polls.ts';
import { restJson, serviceHeaders, UpstreamError } from '../_shared/rest.ts';
import { verifyTurnstile } from '../_shared/turnstile.ts';

export type PollPublicDeps = { env: ServiceEnv & PollEnv; fetch: typeof fetch };

/** What the page renders. `options` is empty for someone who never voted on an ended poll. */
export type PollView = {
  question: PollQuestion;
  optionCount: number;
  expiresAt: string;
  /** Still taking votes. */
  open: boolean;
  /** Closed early by its owner. */
  closed: boolean;
  myVote: number | null;
  /** Per option, only once this voter voted. */
  counts: number[] | null;
  options: { position: number; imageUrl: string | null }[];
  captchaSiteKey: string | null;
};

/** A view or a vote is a few short fields; anything bigger is not the page. */
export const MAX_BODY_BYTES = 2048;
/** The images' signed links outlive a visit, not a forward. */
export const SIGNED_URL_TTL_S = 15 * 60;
export const CAPTCHA_ACTION = 'poll_vote';

const SITE_KEY = /^[0-9A-Za-z_-]{10,100}$/;
const CAPTCHA_MAX = 2048;

type Input =
  | { op: 'view'; token: string; voterId: string }
  | { op: 'vote'; token: string; voterId: string; option: number; captchaToken: string | null };

type Row = {
  userId: string;
  pollId: string;
  question: PollQuestion;
  optionCount: number;
  expiresAt: string;
  closed: boolean;
  open: boolean;
  myVote: number | null;
  counts: number[] | null;
};

type Answer = { outcome: string; status: number; body: unknown; words?: Record<string, string> };

const VOTE_ERRORS: ReadonlyMap<string, { status: number; error: string }> = new Map([
  ['not_found', { status: 404, error: 'not_found' }],
  ['closed', { status: 410, error: 'closed' }],
  ['full', { status: 409, error: 'full' }],
  ['network_limit', { status: 409, error: 'network_limit' }],
  ['rate_limited', { status: 429, error: 'rate_limited' }],
  ['invalid', { status: 400, error: 'invalid' }],
]);

const INVALID: Answer = { outcome: 'invalid', status: 400, body: { error: 'invalid' } };
const NOT_FOUND: Answer = { outcome: 'not_found', status: 404, body: { error: 'not_found' } };

const isOption = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= POLL_MAX_OPTIONS;

function parseInput(text: string): Input | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(body)) return null;
  const { op, token, voterId, option, captchaToken } = body;
  if (typeof token !== 'string' || !POLL_TOKEN.test(token) || typeof voterId !== 'string' || !UUID.test(voterId)) return null;
  if (op === 'view') return { op, token, voterId: voterId.toLowerCase() };
  if (op !== 'vote' || !isOption(option)) return null;
  if (captchaToken !== undefined && captchaToken !== null && (typeof captchaToken !== 'string' || captchaToken.length > CAPTCHA_MAX)) return null;
  return { op, token, voterId: voterId.toLowerCase(), option, captchaToken: captchaToken ?? null };
}

async function rpc(deps: PollPublicDeps, name: string, body: unknown): Promise<unknown> {
  return restJson(deps.fetch, `${deps.env.supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { ...serviceHeaders(deps.env), 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** The owner's switch and the captcha site key; polls off reads as no poll at all. */
async function readConfig(deps: PollPublicDeps): Promise<{ polls: boolean; siteKey: string | null }> {
  const config = await rpc(deps, 'public_app_config', {});
  if (!isRecord(config)) throw new UpstreamError('public_app_config: unexpected answer');
  const key = config.captcha_site_key;
  return { polls: config.polls === true, siteKey: typeof key === 'string' && SITE_KEY.test(key) ? key : null };
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

function parseRow(value: unknown): Row | null {
  if (value === null) return null;
  if (!isRecord(value)) throw new UpstreamError('poll_view: unexpected answer');
  const { id, user_id: userId, question, option_count: optionCount, expires_at: expiresAt, closed_at: closedAt } = value;
  const { open, my_vote: myVote, counts } = value;
  const asked = oneOf(POLL_QUESTIONS, question);
  const valid =
    typeof id === 'string' &&
    UUID.test(id) &&
    typeof userId === 'string' &&
    UUID.test(userId) &&
    asked !== null &&
    typeof optionCount === 'number' &&
    Number.isInteger(optionCount) &&
    optionCount >= POLL_MIN_OPTIONS &&
    optionCount <= POLL_MAX_OPTIONS &&
    typeof expiresAt === 'string' &&
    (closedAt === null || typeof closedAt === 'string') &&
    typeof open === 'boolean' &&
    (myVote === null || (isOption(myVote) && myVote <= optionCount)) &&
    (counts === null || (Array.isArray(counts) && counts.length === optionCount && counts.every(isCount)));
  if (!valid) throw new UpstreamError('poll_view: unexpected answer');
  return {
    userId: userId.toLowerCase(),
    pollId: id.toLowerCase(),
    question: asked,
    optionCount,
    expiresAt,
    closed: closedAt !== null,
    open,
    myVote,
    counts,
  };
}

/** The view a token and voter get; null when no poll has that token. */
async function viewOf(deps: PollPublicDeps, tokenHash: string, voterId: string, siteKey: string | null): Promise<PollView | null> {
  const row = parseRow(await rpc(deps, 'poll_view', { p_token_hash: tokenHash, p_voter_id: voterId }));
  if (row === null) return null;
  // Someone who never voted sees nothing of an ended poll; a voter keeps seeing the result.
  const showImages = row.open || row.myVote !== null;
  const paths = showImages ? Array.from({ length: row.optionCount }, (_, index) => pollImagePath(row.userId, row.pollId, index + 1)) : [];
  const urls = paths.length === 0 ? new Map<string, string>() : await signedUrls(deps.env, deps.fetch, paths, SIGNED_URL_TTL_S);
  return {
    question: row.question,
    optionCount: row.optionCount,
    expiresAt: row.expiresAt,
    open: row.open,
    closed: row.closed,
    myVote: row.myVote,
    counts: row.myVote === null ? null : row.counts,
    options: paths.map((path, index) => ({ position: index + 1, imageUrl: urls.get(path) ?? null })),
    captchaSiteKey: siteKey,
  };
}

const SALT = /^[0-9a-f]{64}$/;

/** Today's salt, and the poll's own (null once the cleanup dropped it, or for no such poll). */
async function voteSalts(deps: PollPublicDeps, tokenHash: string): Promise<{ day: string; poll: string | null }> {
  const salts = await rpc(deps, 'poll_vote_salts', { p_token_hash: tokenHash });
  if (!isRecord(salts) || typeof salts.day_salt !== 'string' || !SALT.test(salts.day_salt)) throw new UpstreamError('poll_vote_salts: unexpected answer');
  const poll = salts.poll_salt;
  return { day: salts.day_salt, poll: typeof poll === 'string' && SALT.test(poll) ? poll : null };
}

async function vote(deps: PollPublicDeps, request: Request, input: Extract<Input, { op: 'vote' }>, tokenHash: string, siteKey: string | null): Promise<Answer> {
  const network = clientNetwork(request.headers);
  // Only while the page shows the widget: the owner set a site key, and the function has the secret. The word tells
  // the owner a site key without the secret, where the page shows a check nothing verifies.
  const checked = deps.env.turnstileSecret !== '' && siteKey !== null;
  const words = { ip: network.source, captcha: checked ? 'checked' : 'off' };
  if (checked) {
    const passed = input.captchaToken !== null && (await verifyTurnstile(deps.fetch, deps.env.turnstileSecret, input.captchaToken, CAPTCHA_ACTION));
    if (!passed) return { outcome: 'captcha', status: 403, body: { error: 'captcha' }, words };
  }
  const salts = await voteSalts(deps, tokenHash);
  const outcome = await rpc(deps, 'cast_poll_vote', {
    p_token_hash: tokenHash,
    p_voter_id: input.voterId,
    p_ip_hash: await ipHash(salts.day, network.hourly),
    // Without the poll's salt the poll can't take this vote anyway (gone, or ended and cleaned up).
    p_net_hash: await ipHash(salts.poll ?? salts.day, network.perPoll),
    p_position: input.option,
  });
  if (outcome === 'voted' || outcome === 'already_voted') {
    const view = await viewOf(deps, tokenHash, input.voterId, siteKey);
    return view === null ? { ...NOT_FOUND, words } : { outcome, status: 200, body: view, words };
  }
  const known = typeof outcome === 'string' ? VOTE_ERRORS.get(outcome) : undefined;
  if (known === undefined) throw new UpstreamError('cast_poll_vote: unexpected answer');
  return { outcome: known.error, status: known.status, body: { error: known.error }, words };
}

async function answer(request: Request, deps: PollPublicDeps): Promise<Answer> {
  if (request.method !== 'POST') return { outcome: 'invalid', status: 405, body: { error: 'method_not_allowed' } };
  const body = await readBoundedText(request, MAX_BODY_BYTES);
  if (!body.ok) return { outcome: 'too_large', status: 413, body: { error: 'too_large' } };
  const input = parseInput(body.text);
  if (input === null) return INVALID;
  try {
    const config = await readConfig(deps);
    if (!config.polls) return NOT_FOUND;
    const tokenHash = await pollTokenHash(input.token);
    if (input.op === 'vote') return await vote(deps, request, input, tokenHash, config.siteKey);
    const view = await viewOf(deps, tokenHash, input.voterId, config.siteKey);
    return view === null ? NOT_FOUND : { outcome: 'viewed', status: 200, body: view };
  } catch {
    return { outcome: 'error', status: 500, body: { error: 'internal' } };
  }
}

export async function handlePollPublic(request: Request, deps: PollPublicDeps): Promise<Response> {
  const origin = request.headers.get('origin');
  // Not the page: no CORS headers, so a browser elsewhere can't read even the refusal.
  if (origin === null || !allowedOrigins(deps.env.pollLocalOrigin).includes(origin)) {
    return reply('forbidden', 403, { error: 'forbidden' });
  }
  const cors = corsHeaders(origin);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const { outcome, status, body, words = {} } = await answer(request, deps);
  return reply(outcome, status, body, words, { ...cors, 'cache-control': 'no-store' });
}
