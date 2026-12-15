// The resale helper: Claude drafts a listing from one garment's enum attributes (docs/ai.md#resale-drafts).
// Nothing is stored or cached; logs carry only outcome words.

import {
  GARMENT_CATEGORIES,
  GARMENT_COLORS,
  GARMENT_FITS,
  GARMENT_MATERIALS,
  GARMENT_PATTERNS,
  SEASONS,
} from '../_shared/catalog.ts';
import type { ClaudeEnv, SupabaseEnv } from '../_shared/env.ts';
import { isIsoDate, isRecord, UUID } from '../_shared/guards.ts';
import { callerOf, readJson, reply } from '../_shared/http.ts';
import { runClaude } from '../_shared/providers.ts';
import { consumeQuota } from '../_shared/quota.ts';
import { buildResaleRequest, parseDraft, RESALE_CLAUDE_TIMEOUT_MS, type ResaleDraft, type ResalePiece } from '../_shared/resale.ts';
import { restRows, userHeaders } from '../_shared/rest.ts';
import type { Language } from '../_shared/searchTerms.ts';

export type ResaleDraftDeps = { env: SupabaseEnv & ClaudeEnv; fetch: typeof fetch };

export type ResaleDraftResponse = { kind: 'ok' } & ResaleDraft;

const LANGUAGES = ['en', 'es'] as const;
/** The only columns read: the brand, size, notes and price never reach this function. */
const COLUMNS = 'category,colors,pattern,material,fit,seasons,formality';

type Input = { garmentId: string; date: string; language: Language };

async function readInput(request: Request): Promise<Input | null> {
  const body = await readJson(request);
  if (!isRecord(body) || typeof body.garmentId !== 'string' || !UUID.test(body.garmentId) || !isIsoDate(body.date)) return null;
  const language = LANGUAGES.find((candidate) => candidate === body.language);
  return language === undefined ? null : { garmentId: body.garmentId.toLowerCase(), date: body.date, language };
}

const oneOf = <T extends string>(allowed: readonly T[], value: unknown): T | null => allowed.find((candidate) => candidate === value) ?? null;

const manyOf = <T extends string>(allowed: readonly T[], value: unknown): T[] =>
  Array.isArray(value) ? allowed.filter((candidate) => (value as unknown[]).includes(candidate)) : [];

/** The row as catalog values only; null without a category, which leaves nothing to describe. */
function pieceFrom(row: Record<string, unknown>): ResalePiece | null {
  const category = oneOf(GARMENT_CATEGORIES, row.category);
  if (category === null) return null;
  return {
    category,
    colors: manyOf(GARMENT_COLORS, row.colors),
    pattern: oneOf(GARMENT_PATTERNS, row.pattern),
    material: oneOf(GARMENT_MATERIALS, row.material),
    fit: oneOf(GARMENT_FITS, row.fit),
    seasons: manyOf(SEASONS, row.seasons),
    formality: typeof row.formality === 'number' ? row.formality : null,
  };
}

export async function handleResaleDraft(request: Request, deps: ResaleDraftDeps): Promise<Response> {
  if (request.method !== 'POST') return reply('invalid', 405, { error: 'method_not_allowed' });
  const caller = callerOf(request);
  if (caller === null) return reply('invalid', 401, { error: 'unauthorized' });
  const input = await readInput(request);
  if (input === null) return reply('invalid', 400, { error: 'invalid_input' });

  const { env, fetch: fetchFn } = deps;
  try {
    // Only the caller's own garment, read before the quota is spent: RLS alone would also show a household
    // member's shared one (docs/red-team.md#household-mode).
    const url = `${env.supabaseUrl}/rest/v1/garments?id=eq.${input.garmentId}&user_id=eq.${caller.userId}&select=${COLUMNS}`;
    const [row] = await restRows(fetchFn, url, userHeaders(env, caller.auth));
    if (!isRecord(row)) return reply('not_found', 404, { error: 'not_found' });
    const piece = pieceFrom(row);
    if (piece === null) return reply('incomplete', 422, { error: 'incomplete' });
    if (!(await consumeQuota(env, fetchFn, caller.userId, 'resale_draft', input.date))) {
      return reply('over_quota', 429, { error: 'over_quota' });
    }
    const draft = parseDraft(await runClaude(env, fetchFn, buildResaleRequest(piece, input.language), RESALE_CLAUDE_TIMEOUT_MS));
    if (draft === null) return reply('unavailable', 503, { error: 'draft_unavailable' });
    return reply('drafted', 200, { kind: 'ok', ...draft } satisfies ResaleDraftResponse);
  } catch {
    // The garment or quota read failed; Claude wasn't called.
    return reply('error', 500, { error: 'internal' });
  }
}
