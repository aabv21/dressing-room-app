// The model calls: Jev (TypeSafe's System One) and Claude's Messages API. Each answers null on any
// failure, so callers fall back instead of failing.

import type { ClaudeEnv, JevEnv } from './env.ts';
import { fetchJson } from './http.ts';

type FetchFn = typeof fetch;

export const JEV_TIMEOUT_MS = 10_000;
export const CLAUDE_TIMEOUT_MS = 20_000;
/** Per function invocation. */
export const MAX_CONCURRENT_JEV = 5;
const ANTHROPIC_VERSION = '2023-06-01';

/** The System One response body, or null on a non-2xx answer, a network error or 10 s passing. */
export function runJev(env: JevEnv, fetchFn: FetchFn, request: unknown): Promise<unknown> {
  return fetchJson(
    fetchFn,
    `${env.typesafeBaseUrl}/v1/systemone`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${env.typesafeApiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(request),
    },
    JEV_TIMEOUT_MS,
  );
}

/** The Messages API response body, or null on a non-2xx answer, a network error or `timeoutMs` passing. */
export function runClaude(
  env: ClaudeEnv,
  fetchFn: FetchFn,
  request: unknown,
  timeoutMs: number = CLAUDE_TIMEOUT_MS,
): Promise<unknown> {
  return fetchJson(
    fetchFn,
    `${env.anthropicBaseUrl}/v1/messages`,
    {
      method: 'POST',
      headers: {
        'x-api-key': env.anthropicApiKey,
        'anthropic-version': ANTHROPIC_VERSION,
        'content-type': 'application/json',
      },
      body: JSON.stringify(request),
    },
    timeoutMs,
  );
}
