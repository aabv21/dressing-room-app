// The user's polls under RLS (never the token hash), their images in the user's own folder, and the call to
// poll-create (docs/api.md#poll-create, docs/app.md#polls-srcpolls).
import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js';

import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import type { PollCreateResponse } from '../../supabase/functions/poll-create/handler.ts';
import type { Database } from '../lib/database.types';
import { functionStatus } from '../lib/functionStatus';
import { runRequest, toRequestError, type RequestResult } from '../lib/requestResult';
import { supabase } from '../lib/supabase';
import { isPollToken } from './pollLink';
import { pollFromRow, type Poll } from './pollModel';

type Client = SupabaseClient<Database>;

const BUCKET = 'garments';
const COLUMNS = 'id, question, option_count, expires_at, closed_at, created_at, options:poll_options(position, votes)';
/** The list shows the newest; at five a day and three days each, that's every live poll and then some. */
export const POLL_LIST_LIMIT = 20;
/** The poll screen's own image links. */
export const POLL_IMAGE_URL_TTL_S = 60 * 60;

/** `network` and `server` leave it unclear whether the poll was made; `upload_refused` is Storage turning the images down. */
export type CreatePollError = 'network' | 'server' | 'over_quota' | 'disabled' | 'images_missing' | 'upload_refused' | 'unknown';

/** `refused`: Storage answered a 4xx; `network`: no answer, or a 5xx worth a retry. */
export type UploadResult = 'ok' | 'network' | 'refused';
export type CreatePollOutcome = { ok: true; result: PollCreateResponse } | { ok: false; error: CreatePollError };

/** `{uid}/polls/{pollId}/{n}.webp`, the same path `_shared/photoStore.ts`'s `pollImagePath` checks. */
export function pollImagePath(userId: string, pollId: string, position: number): string {
  return `${userId}/polls/${pollId}/${String(position)}.webp`;
}

const imagePaths = (userId: string, pollId: string, count: number): string[] =>
  Array.from({ length: count }, (_, index) => pollImagePath(userId, pollId, index + 1));

/** Newest first, `POLL_LIST_LIMIT` at most; throws on failure. */
export async function listPolls(client: Client = supabase): Promise<Poll[]> {
  const { data, error } = await client.from('polls').select(COLUMNS).order('created_at', { ascending: false }).limit(POLL_LIST_LIMIT);
  if (error !== null) throw error;
  return data.flatMap((row) => pollFromRow(row) ?? []);
}

/** Null when there's no such poll (deleted, or removed by the cleanup); throws on failure. */
export async function getPoll(id: string, client: Client = supabase): Promise<Poll | null> {
  const { data, error } = await client.from('polls').select(COLUMNS).eq('id', id).limit(1);
  if (error !== null) throw error;
  return data[0] === undefined ? null : pollFromRow(data[0]);
}

/** Closes an open poll early; the server stamps the time. */
export function closePoll(id: string, client: Client = supabase): Promise<RequestResult> {
  return runRequest(
    () => client.from('polls').update({ closed_at: new Date().toISOString() }).eq('id', id).is('closed_at', null).select('id'),
    ({ data }) => Array.isArray(data) && data.length > 0,
  );
}

/** The images first, then the row: a row left behind still names the images for a retry or the sweep. */
export async function deletePoll(userId: string, poll: Pick<Poll, 'id' | 'optionCount'>, client: Client = supabase): Promise<RequestResult> {
  try {
    const removed = await client.storage.from(BUCKET).remove(imagePaths(userId, poll.id, poll.optionCount));
    if (removed.error !== null) return { ok: false, error: toRequestError({}, 'status' in removed.error ? Number(removed.error.status) || 0 : 0) };
  } catch (error) {
    return { ok: false, error: error instanceof TypeError ? 'network' : 'unknown' };
  }
  return runRequest(() => client.from('polls').delete().eq('id', poll.id));
}

const storageStatus = (error: object): number => {
  const status = 'status' in error ? error.status : 'statusCode' in error ? error.statusCode : undefined;
  return Number(status) || 0;
};

/** Uploads `images` as options 1 to n (upserts, so a retry overwrites); stops at the first that fails. */
export async function uploadPollImages(
  userId: string,
  pollId: string,
  images: readonly Uint8Array<ArrayBuffer>[],
  client: Client = supabase,
): Promise<UploadResult> {
  try {
    for (const [index, bytes] of images.entries()) {
      // An exact ArrayBuffer, not a view into a pooled buffer: React Native's fetch sends it as-is.
      const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const { error } = await client.storage.from(BUCKET).upload(pollImagePath(userId, pollId, index + 1), body, { contentType: 'image/webp', upsert: true });
      if (error !== null) {
        const status = storageStatus(error);
        return status >= 400 && status < 500 ? 'refused' : 'network';
      }
    }
    return 'ok';
  } catch {
    return 'network';
  }
}

/** Best effort: what a refused create left behind; account deletion sweeps anything it misses. */
export async function removePollImages(userId: string, pollId: string, count: number, client: Client = supabase): Promise<void> {
  try {
    await client.storage.from(BUCKET).remove(imagePaths(userId, pollId, count));
  } catch {
    // Nothing more to do here.
  }
}

/** Option images by position; a missing one is absent. */
export async function signPollImages(userId: string, poll: Pick<Poll, 'id' | 'optionCount'>, client: Client = supabase): Promise<Map<number, string>> {
  const paths = imagePaths(userId, poll.id, poll.optionCount);
  const { data, error } = await client.storage.from(BUCKET).createSignedUrls(paths, POLL_IMAGE_URL_TTL_S);
  if (error !== null) throw error;
  const urls = new Map<number, string>();
  for (const entry of data) {
    const position = entry.path === null ? -1 : paths.indexOf(entry.path) + 1;
    if (position > 0 && entry.error === null && typeof entry.signedUrl === 'string') urls.set(position, entry.signedUrl);
  }
  return urls;
}

const isCreateResponse = (value: unknown): value is PollCreateResponse =>
  isRecord(value) && typeof value.pollId === 'string' && typeof value.token === 'string' && isPollToken(value.token) && typeof value.expiresAt === 'string';

const STATUS_TO_ERROR: ReadonlyMap<number, CreatePollError> = new Map([
  [403, 'disabled'],
  [409, 'images_missing'],
  [429, 'over_quota'],
]);

function errorFrom(error: unknown): CreatePollError {
  if (error instanceof FunctionsHttpError) {
    const status = functionStatus(error);
    if (status !== undefined && status >= 500) return 'server';
    return (status === undefined ? undefined : STATUS_TO_ERROR.get(status)) ?? 'unknown';
  }
  return error instanceof FunctionsFetchError || error instanceof TypeError ? 'network' : 'unknown';
}

export async function invokePollCreate(body: Record<string, unknown>, client: Client = supabase): Promise<CreatePollOutcome> {
  try {
    const response = await client.functions.invoke<unknown>('poll-create', { body });
    if (response.error !== null) return { ok: false, error: errorFrom(response.error) };
    return isCreateResponse(response.data) ? { ok: true, result: response.data } : { ok: false, error: 'unknown' };
  } catch (error) {
    return { ok: false, error: errorFrom(error) };
  }
}
