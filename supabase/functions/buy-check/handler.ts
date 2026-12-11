// "Should I buy it?": Claude reads a photographed item, code compares it with the closet
// (docs/ai.md#should-i-buy-it), or a saved item is compared again. The photo is never stored here; logs: outcome words.

import { compareWithCloset, type Comparison, type Verdict } from '../_shared/buyCheck.ts';
import { loadGarments, loadProfile } from '../_shared/closetData.ts';
import type { ClaudeEnv, SupabaseEnv } from '../_shared/env.ts';
import {
  buildExtractionRequest,
  EXTRACTION_CLAUDE_TIMEOUT_MS,
  EXTRACTION_MEDIA_TYPES,
  type ExtractionMediaType,
  type GarmentAttributes,
  parseExtraction,
} from '../_shared/extraction.ts';
import { isIsoDate, isRecord, UUID } from '../_shared/guards.ts';
import { callerOf, fetchWithDeadline, reply } from '../_shared/http.ts';
import { runClaude } from '../_shared/providers.ts';
import { consumeQuota } from '../_shared/quota.ts';
import { POSTGREST_TIMEOUT_MS, restRows, UpstreamError, userHeaders } from '../_shared/rest.ts';
import { ATTRIBUTE_COLUMNS, type SavedAttributes, savedAttributesFrom } from '../_shared/savedAttributes.ts';

export type BuyCheckEnv = SupabaseEnv & ClaudeEnv;

export type BuyCheckDeps = { env: BuyCheckEnv; fetch: typeof fetch };

export type { Verdict };

export type BuyCheckResponse = { kind: 'not_garment' } | ({ kind: 'ok'; item: GarmentAttributes } & Comparison);

/** Decoded bytes; the app sends a 784 px photo of a few hundred KB, so this only stops abuse. */
export const MAX_IMAGE_BYTES = 1_500_000;
/** The request body: the image's base64 (4/3 of `MAX_IMAGE_BYTES`) plus room for the other fields. */
export const MAX_BODY_BYTES = 2_100_000;
const LANGUAGES = ['en', 'es'] as const;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

type PhotoInput = { image: string; mediaType: ExtractionMediaType; date: string };
type SavedInput = { wishlistItemId: string; date: string };
type Input = PhotoInput | SavedInput;

/** The decoded size of well-formed base64, or null when it isn't. */
function decodedSize(image: string): number | null {
  if (image.length === 0 || image.length % 4 !== 0 || !BASE64.test(image)) return null;
  const padding = image.endsWith('==') ? 2 : image.endsWith('=') ? 1 : 0;
  return (image.length / 4) * 3 - padding;
}

/** Whether the first bytes are the declared format's: a JPEG's SOI marker or a WebP's RIFF…WEBP header. */
function signatureMatches(image: string, mediaType: ExtractionMediaType): boolean {
  const head = Uint8Array.from(atob(image.slice(0, 16)), (char) => char.charCodeAt(0));
  const text = (from: number, to: number): string => String.fromCharCode(...head.subarray(from, to));
  if (mediaType === 'image/jpeg') return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  return text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP';
}

/**
 * The JSON body, read through a byte count that stops at `MAX_BODY_BYTES` (a declared length over it
 * is refused unread), so an oversized or endless body never reaches the parser; null when not JSON.
 */
async function readCappedJson(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return 'too_large';
  const reader = request.body?.getReader();
  if (reader === undefined) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return 'too_large';
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return null;
  }
}

/** `too_large` for a body or image over its cap, null when malformed. `language` is checked but unused: the answer has no text. */
async function readInput(request: Request): Promise<Input | 'too_large' | null> {
  const body = await readCappedJson(request);
  if (body === 'too_large') return 'too_large';
  if (!isRecord(body)) return null;
  const { image, mediaType, date, language, wishlistItemId } = body;
  if (wishlistItemId !== undefined) {
    const valid = image === undefined && typeof wishlistItemId === 'string' && UUID.test(wishlistItemId) && isIsoDate(date);
    return valid && LANGUAGES.some((candidate) => candidate === language) ? { wishlistItemId: wishlistItemId.toLowerCase(), date } : null;
  }
  const knownType = EXTRACTION_MEDIA_TYPES.find((candidate) => candidate === mediaType);
  if (typeof image !== 'string' || knownType === undefined || !isIsoDate(date)) return null;
  if (!LANGUAGES.some((candidate) => candidate === language)) return null;
  // Checked on the length first, so an oversized body is refused before the regex walks it.
  if (Math.floor(image.length / 4) * 3 - 2 > MAX_IMAGE_BYTES) return 'too_large';
  const size = decodedSize(image);
  if (size === null || size < 12 || !signatureMatches(image, knownType)) return null;
  if (size > MAX_IMAGE_BYTES) return 'too_large';
  return { image, mediaType: knownType, date };
}

const itemUrl = (env: SupabaseEnv, id: string): string => `${env.supabaseUrl}/rest/v1/wishlist_items?id=eq.${id}`;

/** Read with the caller's token, so another user's item is missing (null); throws when the row can't be read. */
async function loadSavedItem(deps: BuyCheckDeps, auth: string, id: string): Promise<SavedAttributes | null> {
  const [row] = await restRows(deps.fetch, `${itemUrl(deps.env, id)}&select=${ATTRIBUTE_COLUMNS}`, userHeaders(deps.env, auth));
  if (row === undefined) return null;
  const item = savedAttributesFrom(row);
  if (item === null) throw new UpstreamError('wishlist_items: unexpected row');
  return item;
}

async function storeResult(deps: BuyCheckDeps, auth: string, id: string, result: Comparison): Promise<void> {
  const response = await fetchWithDeadline(
    deps.fetch,
    itemUrl(deps.env, id),
    {
      method: 'PATCH',
      headers: { ...userHeaders(deps.env, auth), 'content-type': 'application/json', prefer: 'return=minimal' },
      body: JSON.stringify({
        verdict: result.verdict,
        duplicate_ids: result.duplicates.map((duplicate) => duplicate.id),
        new_outfits: result.newOutfits,
        // The database's clock, like `reviewed_at`.
        checked_at: 'now',
      }),
    },
    POSTGREST_TIMEOUT_MS,
  );
  if (!response.ok) throw new UpstreamError(`wishlist_items: HTTP ${String(response.status)}`);
}

/** The stored attributes against today's closet: no photo and no Claude call, but one `buy_check` use like any check. */
async function checkAgain(deps: BuyCheckDeps, caller: { auth: string; userId: string }, input: SavedInput): Promise<Response> {
  const { env, fetch: fetchFn } = deps;
  const [item, garments] = await Promise.all([loadSavedItem(deps, caller.auth, input.wishlistItemId), loadGarments(env, fetchFn, caller.auth)]);
  if (item === null) return reply('not_found', 404, { error: 'not_found' });
  if (!(await consumeQuota(env, fetchFn, caller.userId, 'buy_check', input.date))) {
    return reply('over_quota', 429, { error: 'over_quota' });
  }
  const comparison = compareWithCloset(item, garments);
  await storeResult(deps, caller.auth, input.wishlistItemId, comparison);
  return reply('checked_again', 200, { kind: 'ok', item, ...comparison } satisfies BuyCheckResponse, { verdict: comparison.verdict });
}

export async function handleBuyCheck(request: Request, deps: BuyCheckDeps): Promise<Response> {
  if (request.method !== 'POST') return reply('invalid', 405, { error: 'method_not_allowed' });
  const caller = callerOf(request);
  if (caller === null) return reply('invalid', 401, { error: 'unauthorized' });
  const { auth, userId } = caller;
  const input = await readInput(request);
  if (input === null) return reply('invalid', 400, { error: 'invalid_input' });
  if (input === 'too_large') return reply('too_large', 413, { error: 'image_too_large' });

  const { env, fetch: fetchFn } = deps;
  try {
    if ('wishlistItemId' in input) return await checkAgain(deps, caller, input);
    // Read first, so a database failure answers 500 without spending the quota.
    const [garments, profile] = await Promise.all([loadGarments(env, fetchFn, auth), loadProfile(env, fetchFn, auth)]);
    if (!(await consumeQuota(env, fetchFn, userId, 'buy_check', input.date))) {
      return reply('over_quota', 429, { error: 'over_quota' });
    }

    const clothingType = profile?.clothing_type ?? 'everything';
    const extraction = buildExtractionRequest(input.image, clothingType, input.mediaType);
    const answer = await runClaude(env, fetchFn, extraction, EXTRACTION_CLAUDE_TIMEOUT_MS);
    if (answer === null) return reply('unavailable', 503, { error: 'analysis_unavailable' });
    const parsed = parseExtraction(answer, clothingType);
    if (parsed.kind === 'failed') {
      if (parsed.reason === 'not_garment') return reply('not_garment', 200, { kind: 'not_garment' } satisfies BuyCheckResponse);
      return reply('unreadable', 503, { error: 'analysis_unavailable' });
    }

    const comparison = compareWithCloset(parsed.attributes, garments);
    const result: BuyCheckResponse = { kind: 'ok', item: parsed.attributes, ...comparison };
    return reply('checked', 200, result, { verdict: comparison.verdict });
  } catch {
    // A database read or write failed; Claude wasn't called after a failed quota.
    return reply('error', 500, { error: 'internal' });
  }
}
