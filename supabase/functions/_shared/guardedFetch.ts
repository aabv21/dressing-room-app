// One fetch of a link the caller doesn't control, with every SSRF and abuse limit applied to every
// hop (docs/red-team.md#link-import-ssrf).

import { checkLink, resolvesPublic, type ResolveDns } from './linkGuard.ts';

/** Says who is asking and where to read why; never a browser's string. */
export const LINK_USER_AGENT = 'DressingRoom-LinkImport/1.0 (+https://aabv21.github.io/dressing-room-privacy/)';

/** For DNS, every hop and the whole body together. */
export const FETCH_DEADLINE_MS = 10_000;
export const MAX_REDIRECTS = 3;

export type FetchLimits = { maxBytes: number; accept: string; types: readonly string[] };

export const PAGE_LIMITS: FetchLimits = { maxBytes: 2 * 1024 * 1024, accept: 'text/html', types: ['text/html'] };

/** The formats the phone's upload pipeline decodes; `accept` steers content negotiation away from AVIF. */
export const IMAGE_LIMITS: FetchLimits = {
  maxBytes: 5 * 1024 * 1024,
  accept: 'image/webp,image/jpeg,image/png',
  types: ['image/jpeg', 'image/png', 'image/webp'],
};

export type FetchFailure = 'blocked' | 'unreachable' | 'timeout' | 'wrong_type' | 'too_large';

export type GuardedDeps = { fetch: typeof fetch; resolveDns: ResolveDns };

/** `charset`: the Content-Type's, lowercased, or null when it names none. */
export type GuardedResult =
  | { ok: true; body: Uint8Array; type: string; charset: string | null; finalUrl: URL }
  | { ok: false; failure: FetchFailure };

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

const fail = (failure: FetchFailure): GuardedResult => ({ ok: false, failure });

function mediaType(header: string | null): string | null {
  const type = header?.split(';')[0]?.trim().toLowerCase();
  return type === undefined || type === '' ? null : type;
}

function charsetOf(header: string | null): string | null {
  const match = /;\s*charset\s*=\s*"?([^";\s]+)/i.exec(header ?? '');
  return match?.[1]?.toLowerCase() ?? null;
}

async function discard(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

/** The body, read chunk by chunk and cancelled once it passes `maxBytes` or the deadline aborts. */
async function readCapped(response: Response, maxBytes: number, signal: AbortSignal): Promise<Uint8Array | 'too_large' | 'timeout'> {
  const reader = response.body?.getReader();
  if (reader === undefined) return new Uint8Array();
  const onAbort = (): void => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (signal.aborted) return 'timeout';
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return 'too_large';
      }
      chunks.push(value);
    }
    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return body;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Each hop is checked like the first link (https, default port, no credentials, no IP literal or
 * internal name) and its name resolved: one non-public address blocks it. Redirects are followed
 * here, never by `fetch`, so no hop escapes the checks. No cookie is ever sent: there is no jar.
 */
// NOTE: `fetch` resolves the name again, so DNS rebinding can race the check (answers are parsed fields only); upgrade: pin the checked address; trigger: the runtime gains a resolver hook.
export async function guardedFetch(start: URL, limits: FetchLimits, deps: GuardedDeps): Promise<GuardedResult> {
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => {
    controller.abort();
  }, FETCH_DEADLINE_MS);
  try {
    let next = start;
    for (let hop = 0; ; hop += 1) {
      const checked = checkLink(next.href);
      if (!checked.ok) return fail('blocked');
      const { url } = checked;
      const resolved = await resolvesPublic(url.hostname, deps.resolveDns, signal);
      if (signal.aborted) return fail('timeout');
      if (resolved === 'private') return fail('blocked');
      if (resolved === 'unresolved') return fail('unreachable');

      const response = await deps.fetch(url.href, {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: { 'user-agent': LINK_USER_AGENT, accept: limits.accept },
      });
      if (REDIRECTS.has(response.status)) {
        await discard(response);
        const location = response.headers.get('location');
        if (location === null || hop >= MAX_REDIRECTS) return fail('unreachable');
        try {
          next = new URL(location, url);
        } catch {
          return fail('unreachable');
        }
        continue;
      }
      if (!response.ok) {
        await discard(response);
        return fail('unreachable');
      }
      const type = mediaType(response.headers.get('content-type'));
      if (type === null || !limits.types.includes(type)) {
        await discard(response);
        return fail('wrong_type');
      }
      if (Number(response.headers.get('content-length') ?? 0) > limits.maxBytes) {
        await discard(response);
        return fail('too_large');
      }
      const body = await readCapped(response, limits.maxBytes, signal);
      if (body === 'too_large' || body === 'timeout') return fail(body);
      return { ok: true, body, type, charset: charsetOf(response.headers.get('content-type')), finalUrl: url };
    }
  } catch {
    // A refused connection, a TLS or DNS failure, or the deadline aborting the request.
    return fail(signal.aborted ? 'timeout' : 'unreachable');
  } finally {
    clearTimeout(timer);
  }
}
