// Finding the pieces in one mirror or outfit photo: Claude proposes a box per piece, the app has the user
// confirm them (docs/api.md#detect-garments). The photo is never stored here; logs: outcome words.

import { buildDetectionRequest, type DetectedGarment, parseDetection } from '../_shared/detection.ts';
import type { ClaudeEnv, ServiceEnv } from '../_shared/env.ts';
import { EXTRACTION_CLAUDE_TIMEOUT_MS } from '../_shared/extraction.ts';
import { isIsoDate, isRecord } from '../_shared/guards.ts';
import { callerOf, reply } from '../_shared/http.ts';
import { readCappedJson, readImage } from '../_shared/imageInput.ts';
import { runClaude } from '../_shared/providers.ts';
import { consumeQuota } from '../_shared/quota.ts';

export type DetectGarmentsEnv = ServiceEnv & ClaudeEnv;

export type DetectGarmentsDeps = { env: DetectGarmentsEnv; fetch: typeof fetch };

export type DetectGarmentsResponse = { garments: DetectedGarment[] };

export async function handleDetectGarments(request: Request, deps: DetectGarmentsDeps): Promise<Response> {
  if (request.method !== 'POST') return reply('invalid', 405, { error: 'method_not_allowed' });
  const caller = callerOf(request);
  if (caller === null) return reply('invalid', 401, { error: 'unauthorized' });
  const body = await readCappedJson(request);
  if (body === 'too_large') return reply('too_large', 413, { error: 'image_too_large' });
  if (!isRecord(body) || !isIsoDate(body.date)) return reply('invalid', 400, { error: 'invalid_input' });
  const photo = readImage(body.image, body.mediaType);
  if (photo === null) return reply('invalid', 400, { error: 'invalid_input' });
  if (photo === 'too_large') return reply('too_large', 413, { error: 'image_too_large' });

  const { env, fetch: fetchFn } = deps;
  try {
    if (!(await consumeQuota(env, fetchFn, caller.userId, 'detection', body.date))) {
      return reply('over_quota', 429, { error: 'over_quota' });
    }
  } catch {
    // The quota RPC failed: Claude isn't called without a counted use.
    return reply('error', 500, { error: 'internal' });
  }

  const answer = await runClaude(env, fetchFn, buildDetectionRequest(photo.image, photo.mediaType), EXTRACTION_CLAUDE_TIMEOUT_MS);
  if (answer === null) return reply('unavailable', 503, { error: 'analysis_unavailable' });
  const parsed = parseDetection(answer);
  if (parsed.kind === 'failed') return reply('unreadable', 503, { error: 'analysis_unavailable' });
  const result: DetectGarmentsResponse = { garments: parsed.garments };
  const words = { count: String(parsed.garments.length), ...(parsed.truncated === true ? { truncated: 'true' } : {}) };
  return reply('detected', 200, result, words);
}
